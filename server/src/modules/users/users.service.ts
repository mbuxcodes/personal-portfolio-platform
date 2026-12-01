import {
  createSettingService,
  type InitialSetting,
  type SettingService,
} from '#modules/settings/settings.service';
import { userRepository, type UserStore } from '#modules/users/users.repository';
import type { ErrorDetail } from '#utils/application-error';
import { ValidationFailedError } from '#utils/application-error';
import type { AuditLog } from '#utils/audit-log';
import { checkPasswordPolicy, hashPassword } from '#utils/password-protection';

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

export interface UserServiceDependencies {
  users?: UserStore;
  settings?: SettingService;
  auditLog: AuditLog;
  /** The clock, replaceable in tests. */
  now?: () => Date;
}

/**
 * The service of the single User. At this milestone it holds the two operations of the operations
 * tool (M4.4, TD-034); sign-in and password change arrive in Phase 5.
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
    now = () => new Date(),
  } = dependencies;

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
