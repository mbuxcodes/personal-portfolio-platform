import type { Types } from 'mongoose';
import { translateDataErrors } from '#database/data-errors';
import { caseInsensitiveCollation } from '#database/mongoose-conventions';
import { toPlainRecord, type PlainRecord } from '#database/plain-record';
import {
  PASSWORD_HASH_FIELD,
  SYSTEM_USER_ID,
  UserModel,
  type UserFields,
} from '#modules/users/users.model';

/** A User as every repository method returns it: never with the protected password field. */
export type UserRecord = PlainRecord<Omit<UserFields, 'passwordHash'>, Types.ObjectId>;

/** A User with its protected password field. Only the authentication lookup returns this. */
export type UserRecordWithPasswordHash = PlainRecord<UserFields, Types.ObjectId>;

export interface NewUser {
  email: string;
  passwordHash: string;
  /** Set at creation. Defaults to the moment of creation. */
  sessionsValidFrom?: Date;
}

/** Applied to every update: the schema rules run, and the record after the change comes back. */
const UPDATE_OPTIONS = { returnDocument: 'after', runValidators: true } as const;

/** The protected field is left out whatever the source of the record. */
function withoutPasswordHash(record: UserRecordWithPasswordHash | UserRecord): UserRecord {
  const copy: Record<string, unknown> = { ...record };
  delete copy[PASSWORD_HASH_FIELD];
  return copy as unknown as UserRecord;
}

function toUserRecord(source: object): UserRecord {
  return withoutPasswordHash(toPlainRecord<UserFields, Types.ObjectId>(source));
}

/**
 * The thin repository of the single User (`DATABASE_DESIGN.md` Section 6.1, TD-034). It follows the
 * repository convention of `plain-record.ts`: plain data out, every operation through
 * `translateDataErrors`, and no business rule. When a limit is reached, what a failed attempt
 * means, and what a block lasts are decisions of the services. Times are given by the caller.
 *
 * There is exactly one User, so the operations that change it need no identifier. An operation
 * that finds no User returns `null`, and the service decides what that means.
 *
 * The password field is never returned, except by `findByEmailForAuthentication`.
 */
export function createUserRepository() {
  const theUser = { _id: SYSTEM_USER_ID };

  return {
    /**
     * Stores the one User. A second call fails in the data layer: a duplicate key failure, which
     * is an `InternalError` because no client can cause it (the operations tool checks first).
     */
    async create(fields: NewUser): Promise<UserRecord> {
      const created = await translateDataErrors(() => UserModel.create(fields));
      return toUserRecord(created);
    },

    /**
     * Runs every rule of the schema on the given fields and stores nothing. A failure is the same
     * `ValidationFailedError` that `create` would throw. The operations tool uses it to find every
     * problem before it writes anything, because no transaction can undo a first write (ADR-24).
     */
    async validateNew(fields: NewUser): Promise<void> {
      await translateDataErrors(() => new UserModel(fields).validate());
    },

    /** Reads the one User, or `null` before setup has created it. The record has no password field. */
    async read(): Promise<UserRecord | null> {
      const found = await translateDataErrors(() => UserModel.findById(SYSTEM_USER_ID).lean());
      return found === null ? null : toUserRecord(found);
    },

    /** Finds the User by email, ignoring letter case. The record has no password field. */
    async findByEmail(email: string): Promise<UserRecord | null> {
      const found = await translateDataErrors(() =>
        UserModel.findOne({ email }).collation(caseInsensitiveCollation()).lean(),
      );
      return found === null ? null : toUserRecord(found);
    },

    /**
     * The authentication lookup: the same as `findByEmail`, and the only operation that asks for
     * the protected password field. Nothing but the sign-in check calls it.
     */
    async findByEmailForAuthentication(email: string): Promise<UserRecordWithPasswordHash | null> {
      const found = await translateDataErrors(() =>
        UserModel.findOne({ email })
          .collation(caseInsensitiveCollation())
          .select(`+${PASSWORD_HASH_FIELD}`)
          .lean(),
      );
      return found === null ? null : toPlainRecord<UserFields, Types.ObjectId>(found);
    },

    /**
     * Adds one failed attempt and records when it happened, in one atomic step, so simultaneous
     * attempts are all counted. Returns the User with the new count.
     */
    async recordFailedAttempt(at: Date): Promise<UserRecord | null> {
      const updated = await translateDataErrors(() =>
        UserModel.findOneAndUpdate(
          theUser,
          { $inc: { failedSignInCount: 1 }, $set: { lastFailedSignInAt: at } },
          UPDATE_OPTIONS,
        ).lean(),
      );
      return updated === null ? null : toUserRecord(updated);
    },

    /** A successful sign-in: the count goes back to 0 and the block is removed. */
    async clearFailedAttempts(): Promise<UserRecord | null> {
      const updated = await translateDataErrors(() =>
        UserModel.findOneAndUpdate(
          theUser,
          { $set: { failedSignInCount: 0 }, $unset: { lockedUntil: '' } },
          UPDATE_OPTIONS,
        ).lean(),
      );
      return updated === null ? null : toUserRecord(updated);
    },

    /** Blocks sign-in until the given time. */
    async setBlockTime(lockedUntil: Date): Promise<UserRecord | null> {
      const updated = await translateDataErrors(() =>
        UserModel.findOneAndUpdate(theUser, { $set: { lockedUntil } }, UPDATE_OPTIONS).lean(),
      );
      return updated === null ? null : toUserRecord(updated);
    },

    /**
     * Moves the session validity moment to the given time, so sessions that began before it end.
     * It only moves forward: an earlier time than the stored one changes nothing, because moving
     * it back would make ended sessions valid again (`DATABASE_DESIGN.md` Section 6.1).
     */
    async moveSessionValidityMoment(validFrom: Date): Promise<UserRecord | null> {
      const updated = await translateDataErrors(() =>
        UserModel.findOneAndUpdate(
          theUser,
          { $max: { sessionsValidFrom: validFrom } },
          UPDATE_OPTIONS,
        ).lean(),
      );
      return updated === null ? null : toUserRecord(updated);
    },

    /**
     * Stores a new protected password. The caller has already checked the password rule and
     * protected the password, so only the protected form arrives here and it is never logged.
     * Whether sessions end, and whether failed attempts reset, are decisions of the service.
     */
    async changePasswordData(passwordHash: string): Promise<UserRecord | null> {
      const updated = await translateDataErrors(() =>
        UserModel.findOneAndUpdate(
          theUser,
          { $set: { [PASSWORD_HASH_FIELD]: passwordHash } },
          UPDATE_OPTIONS,
        ).lean(),
      );
      return updated === null ? null : toUserRecord(updated);
    },

    /**
     * Replaces the protected password with a stronger form of the same password (M5.2, TD-026), in
     * one conditional step: it writes only when the stored value is still `currentHash`, the one
     * that was just verified. A password reset or change that happened in between has stored
     * another value, so nothing is written and the new password stays. Returns `false` then.
     */
    async upgradePasswordHash(currentHash: string, upgradedHash: string): Promise<boolean> {
      const updated = await translateDataErrors(() =>
        UserModel.findOneAndUpdate(
          { ...theUser, [PASSWORD_HASH_FIELD]: currentHash },
          { $set: { [PASSWORD_HASH_FIELD]: upgradedHash } },
          UPDATE_OPTIONS,
        ).lean(),
      );
      return updated !== null;
    },
  };
}

export type UserRepository = ReturnType<typeof createUserRepository>;

/** The part of the User repository that the User service uses. */
export type UserStore = Pick<
  UserRepository,
  | 'read'
  | 'create'
  | 'validateNew'
  | 'findByEmailForAuthentication'
  | 'changePasswordData'
  | 'upgradePasswordHash'
  | 'moveSessionValidityMoment'
  | 'clearFailedAttempts'
  | 'recordFailedAttempt'
  | 'setBlockTime'
>;

export const userRepository = createUserRepository();
