import { Schema, Types, type SchemaOptions, type SchemaTypeOptions } from 'mongoose';
import { isEmailAddress, isWebAddress } from '#utils/format-checks';

/**
 * Building blocks for the data-level rules of `DATABASE_DESIGN.md` Section 8, so that every entity
 * states a rule the same way and a failed rule reaches the caller under the same detail code
 * (`translateDataErrors` reads the validator's `type`, see `data-errors.ts`).
 *
 * Only what the design states is written here. A text field without a stated limit has no limit,
 * and a list without a stated size has no size limit: this file invents none (DV-003, DV-014).
 */

/** The initial limit of descriptive Text fields (DV-003). */
export const LONG_TEXT_LIMIT = 20_000;

/** DV-006: a link is a complete, valid web address. Failure detail code: `INVALID_URL`. */
export const webAddressRule = { validator: isWebAddress, type: 'INVALID_URL' } as const;

/** DV-007: an email address has a valid format. Failure detail code: `INVALID_FORMAT`. */
export const emailRule = { validator: isEmailAddress, type: 'INVALID_FORMAT' } as const;

/**
 * Optional fields hold nothing when they have no value (DV-018). `null` means "no value" and is
 * stored as an absent field, so a record never holds a `null`.
 */
export const nullMeansAbsent = (value: unknown): unknown => (value === null ? undefined : value);

/**
 * A required String (DV-001, DV-003, DV-019): text with surrounding spaces removed, which cannot
 * be missing, empty, or only blank characters, with the stated maximum length when there is one.
 */
export function requiredText(maxlength?: number): SchemaTypeOptions<string> {
  return {
    type: String,
    required: true,
    trim: true,
    ...(maxlength === undefined ? {} : { maxlength }),
  };
}

/**
 * An optional String (DV-001, DV-003, DV-018, DV-019). When a value is given it is trimmed and
 * cannot be blank, so an empty optional value is written as no value at all, never as `''`.
 */
export function optionalText(maxlength?: number): SchemaTypeOptions<string> {
  return {
    type: String,
    trim: true,
    minlength: 1,
    set: nullMeansAbsent,
    ...(maxlength === undefined ? {} : { maxlength }),
  };
}

/**
 * Options for a structure kept inside a record (an Image, a Link): strict in throw mode like every
 * schema (TD-014), no identifier of its own, and no created and updated times, because the
 * record that holds it keeps those. Use `schemaOptions()` for an entity and this for a structure.
 */
export function embeddedSchemaOptions(): SchemaOptions {
  return { strict: 'throw', strictQuery: 'throw', _id: false };
}

/**
 * The fixed, system-assigned identifier of a single-record entity (TD-034, DV-010, DV-011).
 *
 * The entity always gets `id` as its identifier, and no other value is accepted. The data layer
 * then keeps a second record out in two ways: a record with another identifier fails validation,
 * and a record with the same identifier fails the unique index that every collection has on `_id`.
 * No application check is involved, so two simultaneous creations cannot both succeed.
 */
export function fixedIdentifier(id: Types.ObjectId): SchemaTypeOptions<Types.ObjectId> {
  return {
    type: Schema.Types.ObjectId,
    required: true,
    immutable: true,
    default: () => new Types.ObjectId(id),
    validate: {
      validator: (value: Types.ObjectId) => id.equals(value),
      type: 'NOT_ALLOWED_VALUE',
    },
  };
}
