import type {
  AuthenticatedUser,
  SignInCredentials,
  UserService,
} from '#modules/users/users.service';
import type { AuditLog } from '#utils/audit-log';
import {
  issueAccessCredential,
  issueRenewalCredential,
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

export interface AuthServiceDependencies {
  /** The User's side of sign-in: lookup, password check, counters, and block. */
  userService: Pick<UserService, 'authenticate'>;
  /** The credential secrets and lifetimes (`config.session`). */
  session: SessionCredentialSettings;
  /** The clock, replaceable in tests. */
  now?: () => Date;
}

/**
 * The authentication service (ARCHITECTURE_DESIGN.md Section 9). At M5.2 it holds sign-in: the User
 * service decides whether the credentials are right, and this service starts the session. Renewal,
 * the session guard, sign-out, and password change arrive with M5.3 and M5.4.
 */
export function createAuthService({
  userService,
  session,
  now = () => new Date(),
}: AuthServiceDependencies) {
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
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
