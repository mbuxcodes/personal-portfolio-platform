import type {
  AuthenticatedUser,
  SignInCredentials,
  UserService,
} from '#modules/users/users.service';
import { SessionExpiredError, UnauthenticatedError } from '#utils/application-error';
import type { AuditLog, SessionCredentialKind, SessionRefusalReason } from '#utils/audit-log';
import {
  isIssuedBeforeValidityMoment,
  issueAccessCredential,
  issueRenewalCredential,
  verifyAccessCredential,
  verifyRenewalCredential,
  type IssuedCredential,
  type SessionCredentialSettings,
} from '#utils/session-credentials';

/** A successful sign-in: who signed in, and the two credentials issued for the new session. */
export interface SignInSuccess {
  readonly user: AuthenticatedUser;
  readonly credentials: { readonly access: IssuedCredential; readonly renewal: IssuedCredential };
  /** The moment the credentials were issued. The cookies' lifetimes are counted from it. */
  readonly issuedAt: Date;
}

/** A successful renewal: the two new credentials, issued from one moment. */
export interface RenewalSuccess {
  readonly credentials: { readonly access: IssuedCredential; readonly renewal: IssuedCredential };
  /** The moment the credentials were issued. The cookies' lifetimes are counted from it. */
  readonly issuedAt: Date;
}

export interface AuthServiceDependencies {
  /** The User's side of sign-in (lookup, password check, counters, block) and of the session checks. */
  userService: Pick<UserService, 'authenticate' | 'findSessionUser'>;
  /** The credential secrets and lifetimes (`config.session`). */
  session: SessionCredentialSettings;
  /** The clock, replaceable in tests. */
  now?: () => Date;
}

/**
 * The authentication service (ARCHITECTURE_DESIGN.md Section 9). It holds sign-in (M5.2), the check
 * that the session guard makes on every admin request, and session renewal (M5.3). The User service
 * decides whether the credentials are right and holds the validity moment, and this service starts,
 * checks, and renews the session. Sign-out and password change arrive with M5.4.
 *
 * Every credential is opened by the M5.1 module only. This service holds the decisions: which
 * refusal answers which situation, and what is written to the security log.
 */
export function createAuthService({
  userService,
  session,
  now = () => new Date(),
}: AuthServiceDependencies) {
  /**
   * The checks that come after a credential is authentic and unexpired, shared by the guard and
   * renewal: the Admin it names must exist, and it must not have been issued before the validity
   * moment (sign-out, password change, or reset). Returns the Admin, or why it was refused.
   */
  async function checkAgainstAdmin(
    adminId: string,
    issuedAt: Date,
  ): Promise<
    | { readonly isAccepted: true; readonly admin: AuthenticatedUser }
    | { readonly isAccepted: false; readonly reason: SessionRefusalReason }
  > {
    const admin = await userService.findSessionUser(adminId);
    if (admin === null) return { isAccepted: false, reason: 'unknown_admin' };
    if (isIssuedBeforeValidityMoment(issuedAt, admin.sessionsValidFrom)) {
      return { isAccepted: false, reason: 'revoked' };
    }
    return { isAccepted: true, admin: { _id: admin._id, email: admin.email } };
  }

  const refuse = (
    auditLog: AuditLog,
    credential: SessionCredentialKind,
    reason: SessionRefusalReason,
  ): void => auditLog.sessionRefused({ credential, reason });

  return {
    /**
     * AUTH-01. Checks the credentials, then issues both session credentials with the session's
     * start as `now` and one `now` for both, through the M5.1 module only. The success entry is
     * written last, so a sign-in that could not issue its credentials is not logged as a success.
     *
     * @throws InvalidCredentialsError for an unknown email or a wrong password.
     * @throws SignInTemporarilyBlockedError while the account is blocked.
     */
    async signIn(credentials: SignInCredentials, auditLog: AuditLog): Promise<SignInSuccess> {
      const user = await userService.authenticate(credentials, auditLog);

      const issuedAt = now();
      const adminId = user._id.toString();
      const [access, renewal] = await Promise.all([
        issueAccessCredential({ adminId, now: issuedAt }, session),
        issueRenewalCredential({ adminId, now: issuedAt, sessionStartedAt: issuedAt }, session),
      ]);
      auditLog.signInSucceeded();

      return { user, credentials: { access, renewal }, issuedAt };
    },

    /**
     * The session check of every admin request (M5.3, ARCHITECTURE_DESIGN.md Section 9.6). It takes
     * the access credential the request carried, or `undefined` when it carried none, and answers
     * with the Admin or with the refusal that the contract names (API_DESIGN.md Section 5.1):
     *
     * - No credential, or one that is not authentic (malformed, tampered, signed with another
     *   secret or algorithm, a renewal credential, wrong claims): `UNAUTHENTICATED`. There is no
     *   session to renew, and a forgery learns nothing more than a visitor with no cookie.
     * - An authentic credential that has ended (expired, issued before the validity moment, or for
     *   an Admin that no longer exists): `SESSION_EXPIRED`, which sends the client to renew once.
     *
     * An expired credential is refused before the User is read, so only an authentic, unexpired
     * credential costs a database read. A failure of that read is not a refusal: it travels up as
     * the data layer's own error (`503` when the database is unreachable).
     *
     * @throws UnauthenticatedError when there is no authentic credential.
     * @throws SessionExpiredError when an authentic credential is no longer valid.
     */
    async authenticateSession(
      credential: string | undefined,
      auditLog: AuditLog,
    ): Promise<AuthenticatedUser> {
      if (credential === undefined) throw new UnauthenticatedError();
      const at = now();

      const verified = await verifyAccessCredential(credential, session, at);
      if (!verified.isValid) {
        refuse(auditLog, 'access', verified.reason);
        throw verified.reason === 'invalid'
          ? new UnauthenticatedError()
          : new SessionExpiredError();
      }

      const { adminId, issuedAt } = verified.claims;
      const checked = await checkAgainstAdmin(adminId, issuedAt);
      if (!checked.isAccepted) {
        refuse(auditLog, 'access', checked.reason);
        throw new SessionExpiredError();
      }
      return checked.admin;
    },

    /**
     * AUTH-02, session renewal (M5.3, ARCHITECTURE_DESIGN.md Section 9.3). It takes the renewal
     * credential the request carried, or `undefined` when it carried none. The renewal credential is
     * checked for its signature, its expiry (which is the inactivity limit counted from its issue,
     * and never later than the maximum session length), the maximum session length, and the
     * validity moment. Then both credentials are issued again from one moment, and the renewal
     * credential keeps the session's original start, so renewing never extends the session past the
     * maximum.
     *
     * Every refusal is `SESSION_EXPIRED` and nothing else: the contract gives renewal no other
     * answer (API_DESIGN.md Section 5.2), and a client that receives it ends the session. Missing,
     * forged, expired, too old, and ended credentials look the same from outside. The reason is
     * written to the security log only.
     *
     * The success entry is written last, so a renewal that could not issue its credentials is not
     * logged as a success.
     *
     * @throws SessionExpiredError for every credential that cannot be renewed.
     */
    async renew(credential: string | undefined, auditLog: AuditLog): Promise<RenewalSuccess> {
      if (credential === undefined) throw new SessionExpiredError();
      const issuedAt = now();

      const verified = await verifyRenewalCredential(credential, session, issuedAt);
      if (!verified.isValid) {
        refuse(auditLog, 'renewal', verified.reason);
        throw new SessionExpiredError();
      }

      const { adminId, issuedAt: previousIssuedAt, sessionStartedAt } = verified.claims;
      const checked = await checkAgainstAdmin(adminId, previousIssuedAt);
      if (!checked.isAccepted) {
        refuse(auditLog, 'renewal', checked.reason);
        throw new SessionExpiredError();
      }

      const [access, renewal] = await Promise.all([
        issueAccessCredential({ adminId, now: issuedAt }, session),
        issueRenewalCredential({ adminId, now: issuedAt, sessionStartedAt }, session),
      ]);
      auditLog.sessionRenewed();

      return { credentials: { access, renewal }, issuedAt };
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
