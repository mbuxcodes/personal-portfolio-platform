import type {
  AuthenticatedUser,
  PasswordChange,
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

/** A successful password change: the requesting session's new credentials, issued from one moment. */
export type PasswordChangeSuccess = RenewalSuccess;

export interface AuthServiceDependencies {
  /** The User's side of sign-in (lookup, password check, counters, block) and of the session checks. */
  userService: Pick<
    UserService,
    'authenticate' | 'findSessionUser' | 'endSessions' | 'changePassword'
  >;
  /** The credential secrets and lifetimes (`config.session`). */
  session: SessionCredentialSettings;
  /** The clock, replaceable in tests. */
  now?: () => Date;
}

/**
 * The authentication service (ARCHITECTURE_DESIGN.md Section 9). It holds sign-in (M5.2), the check
 * that the session guard makes on every admin request, and session renewal (M5.3). The User service
 * decides whether the credentials are right and holds the validity moment, and this service starts,
 * checks, and renews the session, ends it at sign-out (AUTH-03), and renews it after a password
 * change (AUTH-05).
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

    /**
     * AUTH-03, sign-out (M5.4, ARCHITECTURE_DESIGN.md Section 9.4). It takes the access credential
     * the request carried, or `undefined`, and never fails: whatever the request carried, the
     * caller answers `204` and clears both cookies, so the answer says nothing about whether a
     * session existed.
     *
     * The validity moment moves to now only when the credential proves a session: authentic,
     * unexpired, issued at or after the validity moment, and naming the Admin (the same decision as
     * the guard). A request with no proof changes nothing, because the endpoint is open to every
     * visitor of the site, and ending the Admin's sessions on request from anyone would let any
     * visitor sign the Admin out. A credential that was presented and refused is written to the
     * security log, as the guard does, and a request with no credential is not.
     *
     * Because one Admin exists, moving the moment ends the session on every device (A-14, G-O6).
     * The entry `session_ended` is written after the moment has moved, so it is never written for
     * a sign-out that did not happen. A failure to move the moment travels up as the data layer's
     * own error: the cookies are not cleared then, and the client may try again.
     */
    async signOut(credential: string | undefined, auditLog: AuditLog): Promise<void> {
      if (credential === undefined) return;
      const at = now();

      const verified = await verifyAccessCredential(credential, session, at);
      if (!verified.isValid) {
        refuse(auditLog, 'access', verified.reason);
        return;
      }

      const { adminId, issuedAt } = verified.claims;
      const checked = await checkAgainstAdmin(adminId, issuedAt);
      if (!checked.isAccepted) {
        refuse(auditLog, 'access', checked.reason);
        return;
      }

      await userService.endSessions(at);
      auditLog.sessionEnded({ reason: 'sign_out' });
    },

    /**
     * AUTH-05, password change (M5.4, ARCHITECTURE_DESIGN.md Section 9.5). The Admin is the one the
     * session guard accepted. The User service checks both passwords, stores the new one, and moves
     * the validity moment, which ends every session including the requesting one.
     *
     * The requesting session then continues: both credentials are issued again from one moment,
     * and that moment is never earlier than the stored validity moment, so the new credentials
     * cannot be refused as issued before it, whatever another change or another server's clock did
     * (a credential issued in the same second as the moment is valid, TD-015). The renewal
     * credential starts a session of its own: only the renewal cookie carries the old session's
     * start, and it is sent to the renewal address only, so the password address cannot read it.
     * The Admin has just proved the password again, which is what a sign-in is, so the maximum
     * session length counts from here.
     *
     * The entries are written last, so a change that could not issue credentials is not logged as
     * a success.
     *
     * @throws ValidationFailedError with the details of the contract (`INCORRECT`, `PASSWORD_TOO_WEAK`,
     *   `PASSWORD_UNCHANGED`).
     * @throws SessionExpiredError when the Admin no longer exists.
     */
    async changePassword(
      adminId: string,
      change: PasswordChange,
      auditLog: AuditLog,
    ): Promise<PasswordChangeSuccess> {
      const at = now();
      const validFrom = await userService.changePassword(adminId, change, at, auditLog);

      const issuedAt = validFrom.getTime() > at.getTime() ? validFrom : at;
      const [access, renewal] = await Promise.all([
        issueAccessCredential({ adminId, now: issuedAt }, session),
        issueRenewalCredential({ adminId, now: issuedAt, sessionStartedAt: issuedAt }, session),
      ]);
      auditLog.passwordChanged();
      auditLog.sessionEnded({ reason: 'password_changed' });

      return { credentials: { access, renewal }, issuedAt };
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
