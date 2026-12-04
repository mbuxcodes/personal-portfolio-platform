import { randomBytes } from 'node:crypto';
import {
  createSettingService,
  type InitialSetting,
  type SettingService,
} from '#modules/settings/settings.service';
import { userRepository, type UserStore } from '#modules/users/users.repository';
import type { ErrorDetail } from '#utils/application-error';
import {
  InvalidCredentialsError,
  SessionExpiredError,
  SignInTemporarilyBlockedError,
  ValidationFailedError,
} from '#utils/application-error';
import type { AuditLog } from '#utils/audit-log';
import { checkPasswordPolicy, hashPassword, verifyPassword } from '#utils/password-protection';

/** What the owner gives to create the account and the settings. */
export interface NewOwner extends InitialSetting {
  email: string;
  /** Used once to make the protected form. Never stored, logged, or returned. */
  password: string;
}

export type OwnerSetupState = { userExists: boolean; settingExists: boolean };

export type PasswordCheck =
  { isAcceptable: true } | { isAcceptable: false; details: ErrorDetail[] };

export type CreateOwnerResult =
  | { outcome: 'created' }
  /** Something exists already, so nothing was written. */
  | ({ outcome: 'already_exists' } & OwnerSetupState)
  /** A rule of the password policy or of the data layer was broken, so nothing was written. */
  | { outcome: 'invalid'; details: ErrorDetail[] };

export type ResetPasswordResult =
  | { outcome: 'reset' }
  | { outcome: 'owner_missing' }
  | { outcome: 'invalid'; details: ErrorDetail[] };

/**
 * Thrown when the new password was stored but a later step failed, so sessions that began before
 * the reset may still be valid. The step that failed is the `cause`. Running the reset again with a
 * different password finishes the job.
 */
export class PasswordResetIncompleteError extends Error {
  constructor(cause: unknown) {
    super('The password was changed, but the reset did not finish', { cause });
    this.name = 'PasswordResetIncompleteError';
  }
}

/**
 * Thrown when the new password was stored but the step that ends the other sessions failed, so
 * sessions that began before the change may still be valid. The step that failed is the `cause`.
 * The Admin is told that the request failed, and changing the password again finishes the job.
 */
export class PasswordChangeIncompleteError extends Error {
  constructor(cause: unknown) {
    super('The password was changed, but the other sessions were not ended', { cause });
    this.name = 'PasswordChangeIncompleteError';
  }
}

/** What a password change asks for. Both values are used exactly as typed. */
export interface PasswordChange {
  /** Used to verify and dropped. Never stored, logged, or returned. */
  currentPassword: string;
  /** Used once to make the protected form. Never stored, logged, or returned. */
  newPassword: string;
}

/**
 * The account block of TD-027: after this many consecutive failed sign-ins the account is blocked
 * for this long. They are fixed values of the policy and not configuration, so no environment
 * setting can weaken them by mistake. The per-client rate limit is the separate, configured limit.
 */
export const SIGN_IN_ATTEMPT_LIMITS = {
  /** The failed attempt that sets the block. The next attempt inside the block is refused. */
  maxConsecutiveFailures: 5,
  blockSeconds: 15 * 60,
} as const;

export interface SignInAttemptLimits {
  readonly maxConsecutiveFailures: number;
  readonly blockSeconds: number;
}

/** What sign-in asks for. Both values are used exactly as the client sent them, apart from the email's trim. */
export interface SignInCredentials {
  email: string;
  /** Used to verify and dropped. Never stored, logged, or returned. */
  password: string;
}

/** The Admin whose credentials were right: only what a response may show comes out of the service. */
export interface AuthenticatedUser {
  readonly _id: { toString(): string };
  readonly email: string;
}

/**
 * What the session checks need to know about the Admin (M5.3): who they are, and the validity moment
 * before which no credential counts. Nothing about the password or the sign-in counters.
 */
export interface SessionUser {
  readonly _id: { toString(): string };
  readonly email: string;
  readonly sessionsValidFrom: Date;
}

export interface UserServiceDependencies {
  users?: UserStore;
  settings?: SettingService;
  auditLog: AuditLog;
  /** The account block. Defaults to `SIGN_IN_ATTEMPT_LIMITS`. */
  signInLimits?: SignInAttemptLimits;
  /** The clock, replaceable in tests. */
  now?: () => Date;
}

/**
 * The service of the single User. It holds the two operations of the operations tool (M4.4,
 * TD-034), the User's side of sign-in (M5.2), and the lookup of the session checks (M5.3).
 * Password change and the validity-moment move of sign-out
 * are M5.4.
 *
 * Both operations are safe to run twice: a repeated creation is refused with nothing changed, and
 * a repeated reset only sets the next password. No transaction exists (ADR-24), so each operation
 * validates everything first and orders its writes so that a failure part-way never leaves the
 * owner worse off than before.
 */
export function createUserService(dependencies: UserServiceDependencies) {
  const {
    users = userRepository,
    settings = createSettingService(),
    auditLog,
    signInLimits = SIGN_IN_ATTEMPT_LIMITS,
    now = () => new Date(),
  } = dependencies;

  /**
   * The stand-in for a User who does not exist (AUTH-01, TD-026). Verifying a password against it
   * costs what verifying against a real hash costs, because it is made with the current parameters,
   * so an unknown email takes as long as a wrong password. It is made from random bytes that nobody
   * holds, so no password can match it. It is made the first time it is needed and then kept, and
   * `prepareSignIn` makes it at startup, so the first unknown email after a start is not slower than
   * the rest. A service that never signs in, such as the one of the operations tool, never makes
   * it. A failure to make it is not kept: the next sign-in tries again.
   */
  let dummyHash: Promise<string> | undefined;
  const startDummyHash = (): Promise<string> => {
    const made = hashPassword(randomBytes(32).toString('base64'));
    made.catch(() => undefined);
    return made;
  };
  const dummyPasswordHash = async (): Promise<string> => {
    dummyHash ??= startDummyHash();
    try {
      return await dummyHash;
    } catch {
      dummyHash = startDummyHash();
      return dummyHash;
    }
  };

  const setupState = async (): Promise<OwnerSetupState> => ({
    userExists: (await users.read()) !== null,
    settingExists: await settings.exists(),
  });

  /** The data layer's validation failures become details. Anything else is not ours to handle. */
  const detailsOf = (error: unknown): ErrorDetail[] => {
    if (error instanceof ValidationFailedError) return [...(error.details ?? [])];
    throw error;
  };

  const noDetails = (): ErrorDetail[] => [];

  return {
    /** Which of the two records of the owner exist. Setup may run only when neither does. */
    getOwnerSetupState: setupState,

    /** Checks a new password against the policy, for the first account (no current password). */
    async checkNewPassword(password: string): Promise<PasswordCheck> {
      const result = await checkPasswordPolicy(password);
      if (result.isAcceptable) return { isAcceptable: true };
      return {
        isAcceptable: false,
        details: [{ field: 'password', code: result.code, message: result.message }],
      };
    },

    /**
     * Creates the owner account and the settings. Nothing is written when either exists, when the
     * password breaks the policy, or when any field breaks a data rule: all of that is checked
     * first. The Setting is written before the User, so the account, the thing that matters, exists
     * only when everything else does.
     */
    async createOwner(owner: NewOwner): Promise<CreateOwnerResult> {
      const state = await setupState();
      if (state.userExists || state.settingExists) return { outcome: 'already_exists', ...state };

      const policy = await this.checkNewPassword(owner.password);
      if (!policy.isAcceptable) return { outcome: 'invalid', details: policy.details };

      const passwordHash = await hashPassword(owner.password);
      const newUser = { email: owner.email, passwordHash };
      const initial = { ownerName: owner.ownerName, headline: owner.headline };

      // Both are checked, so one run names every problem and the owner fixes them together.
      const problems = (
        await Promise.all([
          users.validateNew(newUser).then(noDetails, detailsOf),
          settings.validateInitial(initial).then(noDetails, detailsOf),
        ])
      ).flat();
      if (problems.length > 0) return { outcome: 'invalid', details: problems };

      await settings.createInitial(initial);
      await users.create(newUser);
      auditLog.ownerCreated();
      return { outcome: 'created' };
    },

    /**
     * Makes the stand-in hash of `authenticate` now. The server calls it before it listens, so no
     * request pays for it. Safe to call more than once.
     */
    async prepareSignIn(): Promise<void> {
      await dummyPasswordHash();
    },

    /**
     * AUTH-01 (M5.2): checks the credentials of a sign-in. The steps follow
     * ARCHITECTURE_DESIGN.md Section 9.2 (the per-client rate limit of step 2 is applied by the
     * route, before this runs; the credentials of step 6 are issued by the auth service, after this):
     *
     * 1. The User is read by email, ignoring letter case. When there is none, a password is still
     *    verified, against a stand-in hash, and the failure is the same as for a wrong password.
     * 2. When the User is blocked (`lockedUntil` in the future), the attempt is refused with the
     *    time left. The password is not checked, so a correct password cannot end a block, and the
     *    attempt is not counted again.
     * 3. The password is verified by the Argon2id module, in constant time.
     * 4. A wrong password adds one failed attempt. The attempt that reaches the limit sets the block.
     *    Its answer is still the generic failure: the next attempt is the one that is refused.
     *    The count is kept when a block ends, so one more failure blocks again at once. That gives
     *    a guesser one attempt per block, and the Admin who mistypes once more waits again.
     * 5. A right password clears the count and the block and replaces a hash made with weaker
     *    parameters (TD-026).
     *
     * Every refusal that is not a block is `InvalidCredentialsError`, and nothing in it, or in what
     * is logged, says whether the email exists.
     *
     * `requestAuditLog` is the request's own audit log, so the entries carry the request
     * identifier. Without one, the service's log is used. The success entry is not written here:
     * a sign-in succeeds only when the credentials have been issued as well.
     *
     * @throws InvalidCredentialsError for an unknown email or a wrong password.
     * @throws SignInTemporarilyBlockedError while the User is blocked.
     */
    async authenticate(
      { email, password }: SignInCredentials,
      requestAuditLog: AuditLog = auditLog,
    ): Promise<AuthenticatedUser> {
      const at = now();

      const found = await users.findByEmailForAuthentication(email);
      if (found === null) {
        await verifyPassword(await dummyPasswordHash(), password);
        requestAuditLog.signInFailed();
        throw new InvalidCredentialsError();
      }

      if (found.lockedUntil !== undefined && found.lockedUntil.getTime() > at.getTime()) {
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((found.lockedUntil.getTime() - at.getTime()) / 1000),
        );
        requestAuditLog.signInBlocked({ retryAfterSeconds });
        throw new SignInTemporarilyBlockedError(retryAfterSeconds);
      }

      const verification = await verifyPassword(found.passwordHash, password);
      if (!verification.isValid) {
        const updated = await users.recordFailedAttempt(at);
        requestAuditLog.signInFailed();
        if (updated !== null && updated.failedSignInCount >= signInLimits.maxConsecutiveFailures) {
          await users.setBlockTime(new Date(at.getTime() + signInLimits.blockSeconds * 1000));
          requestAuditLog.signInBlocked({ retryAfterSeconds: signInLimits.blockSeconds });
        }
        throw new InvalidCredentialsError();
      }

      await users.clearFailedAttempts();
      if (verification.needsRehash) {
        try {
          await users.upgradePasswordHash(found.passwordHash, await hashPassword(password));
        } catch {
          // The Admin is signed in whatever happens here: the old hash still works, and the
          // next sign-in tries again. A database that is really down fails the next step anyway.
        }
      }

      return { _id: found._id, email: found.email };
    },

    /**
     * The Admin a credential names, for the session guard and for renewal (M5.3), or `null` when no
     * such Admin exists. The one User is read and its identifier is compared with the credential's
     * claim, so a credential for any other identifier names nobody. Only the fields the session
     * checks use leave the service.
     */
    async findSessionUser(adminId: string): Promise<SessionUser | null> {
      const owner = await users.read();
      if (owner === null || owner._id.toString() !== adminId) return null;
      return { _id: owner._id, email: owner.email, sessionsValidFrom: owner.sessionsValidFrom };
    },

    /**
     * Ends every session that began before `at` (AUTH-03, ARCHITECTURE_DESIGN.md Section 9.4) by
     * moving the validity moment to `at`. The repository only moves it forward, so a repeated call,
     * or a call with an earlier time, ends nothing that was still valid and revives nothing.
     */
    async endSessions(at: Date): Promise<void> {
      await users.moveSessionValidityMoment(at);
    },

    /**
     * AUTH-05 (M5.4, ARCHITECTURE_DESIGN.md Section 9.5). Checks the current password, checks the
     * new one against the policy, stores it, and moves the validity moment to `at`, which ends every
     * session that began before it.
     *
     * 1. The Admin the session names must be the owner. The session guard has just checked that, so
     *    a mismatch means the owner is gone, and the session is over.
     * 2. The current password is verified by the Argon2id module in constant time. The new password
     *    is checked for length (`PASSWORD_TOO_WEAK`) whatever the answer, so one answer names every
     *    problem. Whether it equals the current password (`PASSWORD_UNCHANGED`) is only asked when
     *    the current password is right, because it is compared against the stored hash.
     * 3. Nothing is written until every check has passed.
     * 4. The new password is stored first, then the validity moment is moved, taken after the
     *    password is stored so that no sign-in with the old password can begin after the change and
     *    outlive it. That is the order of the reset (M4.4). No transaction exists (ADR-24): when the
     *    second step fails, the failure is `PasswordChangeIncompleteError` and nothing is claimed.
     *
     * `requestAuditLog` is the request's own audit log, so the entry carries the request identifier.
     *
     * Returns the stored validity moment, which may be later than `at` when another change or
     * another server's clock got there first. The caller issues the requesting session's new
     * credentials no earlier than it, so they are never refused as issued before it.
     *
     * @throws SessionExpiredError when the Admin does not exist.
     * @throws ValidationFailedError with `INCORRECT`, `PASSWORD_TOO_WEAK`, or `PASSWORD_UNCHANGED`.
     * @throws PasswordChangeIncompleteError when the password was stored but sessions were not ended.
     */
    async changePassword(
      adminId: string,
      { currentPassword, newPassword }: PasswordChange,
      at: Date,
      requestAuditLog: AuditLog = auditLog,
    ): Promise<Date> {
      const owner = await users.read();
      if (owner === null || owner._id.toString() !== adminId) throw new SessionExpiredError();
      const current = await users.findByEmailForAuthentication(owner.email);
      if (current === null) throw new SessionExpiredError();

      const verification = await verifyPassword(current.passwordHash, currentPassword);
      const details: ErrorDetail[] = [];
      if (!verification.isValid) {
        details.push({
          field: 'currentPassword',
          code: 'INCORRECT',
          message: 'The current password is incorrect.',
        });
      }
      const policy = await checkPasswordPolicy(
        newPassword,
        verification.isValid ? { currentPasswordHash: current.passwordHash } : {},
      );
      if (!policy.isAcceptable) {
        details.push({ field: 'newPassword', code: policy.code, message: policy.message });
      }
      if (details.length > 0) {
        if (!verification.isValid) requestAuditLog.passwordChangeRefused();
        throw new ValidationFailedError(details);
      }

      const passwordHash = await hashPassword(newPassword);
      if ((await users.changePasswordData(passwordHash)) === null) throw new SessionExpiredError();

      try {
        const moved = await users.moveSessionValidityMoment(at);
        if (moved === null) throw new SessionExpiredError();
        return moved.sessionsValidFrom;
      } catch (error) {
        throw new PasswordChangeIncompleteError(error);
      }
    },

    /**
     * Replaces the owner's password and ends every session that began before now. The writes are
     * ordered by what matters most: the new password first, then the moment that ends sessions,
     * taken after the password is stored so that no session can have begun with the old password
     * and outlive the reset, and last the failed-attempt count and the block.
     * @throws PasswordResetIncompleteError when a step after the password change fails.
     */
    async resetPassword(newPassword: string): Promise<ResetPasswordResult> {
      const owner = await users.read();
      if (owner === null) return { outcome: 'owner_missing' };

      // The current hash is needed only for the "must differ" rule of the policy.
      const current = await users.findByEmailForAuthentication(owner.email);
      if (current === null) return { outcome: 'owner_missing' };

      const policy = await checkPasswordPolicy(newPassword, {
        currentPasswordHash: current.passwordHash,
      });
      if (!policy.isAcceptable) {
        return {
          outcome: 'invalid',
          details: [{ field: 'password', code: policy.code, message: policy.message }],
        };
      }

      const passwordHash = await hashPassword(newPassword);
      if ((await users.changePasswordData(passwordHash)) === null) {
        return { outcome: 'owner_missing' };
      }

      try {
        await users.moveSessionValidityMoment(now());
        await users.clearFailedAttempts();
      } catch (error) {
        throw new PasswordResetIncompleteError(error);
      }

      auditLog.passwordReset();
      return { outcome: 'reset' };
    },
  };
}

export type UserService = ReturnType<typeof createUserService>;
