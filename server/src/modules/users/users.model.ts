import mongoose, { Schema, Types } from 'mongoose';
import { emailRule, fixedIdentifier, requiredText } from '#database/data-rules';
import { caseInsensitiveCollation, schemaOptions } from '#database/mongoose-conventions';

/**
 * The fixed identifier of the one User (TD-034, DV-010). The data layer accepts no other value, so
 * a second User cannot exist. It is a system value, not a secret. It is also the identifier that
 * the API reports as `id`.
 */
export const SYSTEM_USER_ID = new Types.ObjectId('000000000000000000000001');

/** The User entity of `DATABASE_DESIGN.md` Section 6.1. Common fields are added by the library. */
export interface UserFields {
  /** The Admin's sign-in identifier. Valid email format. Unique. */
  email: string;
  /** A one-way protected form of the password. Never returned unless explicitly asked for. */
  passwordHash: string;
  /** Consecutive failed sign-in attempts. Default 0. */
  failedSignInCount: number;
  lastFailedSignInAt?: Date;
  /** When set and in the future, sign-in is temporarily blocked. */
  lockedUntil?: Date;
  /** Sessions that began before this moment are no longer valid. */
  sessionsValidFrom: Date;
}

/** The name of the protected field, so that code that handles it names it in one place. */
export const PASSWORD_HASH_FIELD = 'passwordHash';

const base = schemaOptions();

/**
 * Removes the protected field from any conversion of a document to plain data. This is a second
 * line of defense: queries already leave the field out (`select: false`), and the repository
 * removes it from what it returns. A document in memory, such as one just created, still holds it.
 */
function removePasswordHash(_document: unknown, converted: Record<string, unknown>) {
  delete converted[PASSWORD_HASH_FIELD];
  return converted;
}

const userSchema = new Schema<UserFields & { _id: Types.ObjectId }>(
  {
    _id: fixedIdentifier(SYSTEM_USER_ID),
    // DV-007 valid email format, DV-019 trimmed. A letter-case difference is not a different
    // address, so the unique index below compares without regard to case (TD-033).
    email: { ...requiredText(), validate: emailRule },
    // `select: false` keeps the field out of every query result unless the query asks for it.
    passwordHash: { ...requiredText(), select: false },
    failedSignInCount: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: { validator: Number.isInteger, type: 'NOT_ALLOWED_VALUE' },
    },
    lastFailedSignInAt: { type: Date },
    lockedUntil: { type: Date },
    sessionsValidFrom: { type: Date, required: true, default: () => new Date() },
  },
  {
    ...base,
    toJSON: { ...base.toJSON, transform: removePasswordHash },
    toObject: { ...base.toObject, transform: removePasswordHash },
  },
);

// TD-033: the sign-in identifier is unique, ignoring letter case. Queries that look a user up by
// email must use the same rule (`caseInsensitiveCollation()`) to use this index.
userSchema.index({ email: 1 }, { unique: true, collation: caseInsensitiveCollation() });

export const UserModel = mongoose.model('User', userSchema);
