import mongoose from 'mongoose';
import {
  ApplicationError,
  InternalError,
  VALIDATION_DETAIL_CODES,
  ValidationFailedError,
  type ErrorDetail,
  type ValidationDetailCode,
} from '#utils/application-error';
import { fieldNameOf } from '#utils/validation-details';

/** The server error code for a unique index violation. */
const DUPLICATE_KEY_CODE = 11000;

const DUPLICATE_MESSAGE = 'This value is already in use.';

/** What a unique index violation tells the entity that owns the index. */
export interface DuplicateConflict {
  /** The fields of the violated index, under their API names (`_id` is `id`). */
  readonly fields: readonly string[];
  /** The same fields as API details, each with the detail code `DUPLICATE`. */
  readonly details: readonly ErrorDetail[];
  /** Safe to log: it names the fields and never a value. */
  readonly cause: Error;
}

/**
 * Builds the typed error for a duplicate. An entity whose duplicate has a defined API error says
 * so: `onDuplicate: ({ details, cause }) => new DuplicateSkillError(details, { cause })`.
 */
export type DuplicateTranslator = (conflict: DuplicateConflict) => ApplicationError;

export interface DataErrorOptions {
  /**
   * What a duplicate becomes. The API defines exactly one duplicate error, `409 DUPLICATE_SKILL`
   * (`API_DESIGN.md` Section 13.2), and generates public addresses unique, so a client can cause no
   * other conflict. Without this, a duplicate is a server defect: an `InternalError` whose cause
   * names the fields, reported as `500 INTERNAL_ERROR` with no internal name in the response.
   */
  onDuplicate?: DuplicateTranslator;
}

interface DuplicateKeyFailure {
  readonly code: number;
  /** The fields of the index that was violated, as the keys of this object. */
  readonly keyPattern?: Readonly<Record<string, unknown>>;
}

interface ValidationFailure {
  /**
   * Keyed by the full path of the field, such as `professionalLinks.0.address`. The `path` inside
   * an entry of a nested structure is only relative to that structure (`address`), so the key is
   * what names the field.
   */
  readonly errors: Readonly<Record<string, { readonly path: string; readonly kind: string }>>;
}

const isDuplicateKeyError = (error: unknown): error is DuplicateKeyFailure =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  error.code === DUPLICATE_KEY_CODE;

const isDetailCode = (value: string): value is ValidationDetailCode =>
  (VALIDATION_DETAIL_CODES as readonly string[]).includes(value);

/** The detail code for each rule of the library. Anything else is `INVALID_FORMAT`. */
const DETAIL_CODE_BY_KIND = new Map<string, ValidationDetailCode>([
  ['required', 'REQUIRED'],
  ['minlength', 'TOO_SHORT'],
  ['maxlength', 'TOO_LONG'],
  ['enum', 'NOT_ALLOWED_VALUE'],
  ['min', 'NOT_ALLOWED_VALUE'],
  ['max', 'NOT_ALLOWED_VALUE'],
  ['regexp', 'INVALID_FORMAT'],
]);

/**
 * A custom rule names its own detail code through the validator's `type`, such as
 * `{ validator, type: 'LIST_TOO_LONG' }`. This is the same convention that request validation uses.
 */
function detailCodeOf(kind: string): ValidationDetailCode {
  if (isDetailCode(kind)) return kind;
  return DETAIL_CODE_BY_KIND.get(kind) ?? 'INVALID_FORMAT';
}

function messageOf(code: ValidationDetailCode): string {
  switch (code) {
    case 'REQUIRED':
      return 'This field is required.';
    case 'TOO_SHORT':
      return 'This value is too short.';
    case 'TOO_LONG':
      return 'This value is too long.';
    case 'LIST_TOO_LONG':
      return 'This list has too many items.';
    case 'NOT_ALLOWED_VALUE':
      return 'This value is not allowed.';
    default:
      return 'This value is not valid.';
  }
}

/**
 * `technologies.2` becomes `technologies[2]`, the form that request validation uses, and the
 * stored identifier `_id` becomes `id`, the name the API gives it.
 */
function fieldNameOfPath(path: string): string {
  const segments = path.split('.').map((segment) => {
    if (/^\d+$/.test(segment)) return Number(segment);
    return segment === '_id' ? 'id' : segment;
  });
  return fieldNameOf(segments);
}

/**
 * A cause that is safe to log. The library's own messages repeat the rejected values, such as an
 * email address, and logged causes must never carry them (ARCHITECTURE_DESIGN.md 15.3).
 */
const safeCause = (summary: string, fields: readonly string[]): Error =>
  new Error(`${summary} on ${fields.length > 0 ? fields.join(', ') : 'an unknown field'}`);

function translateDuplicateKey(
  failure: DuplicateKeyFailure,
  options: DataErrorOptions,
): ApplicationError {
  const fields = Object.keys(failure.keyPattern ?? {}).map(fieldNameOfPath);
  const conflict: DuplicateConflict = {
    fields,
    details: fields.map((field): ErrorDetail => ({
      field,
      code: 'DUPLICATE',
      message: DUPLICATE_MESSAGE,
    })),
    cause: safeCause('Unique index violated', fields),
  };

  if (options.onDuplicate) return options.onDuplicate(conflict);
  return new InternalError({ cause: conflict.cause });
}

function translateValidation(failure: ValidationFailure): ValidationFailedError {
  const details = new Map<string, ErrorDetail>();

  for (const [path, { kind }] of Object.entries(failure.errors)) {
    const code = detailCodeOf(kind);
    const field = fieldNameOfPath(path);
    const key = `${field}|${code}`;
    if (!details.has(key)) details.set(key, { field, code, message: messageOf(code) });
  }

  const fields = [...new Set([...details.values()].map((detail) => detail.field))];
  return new ValidationFailedError([...details.values()], {
    cause: safeCause('Schema validation failed', fields),
  });
}

/**
 * Turns a constraint failure of the data layer into the typed error of Milestone M2.5 that the
 * rest of the server understands (ADR-19):
 * - A duplicate key failure becomes the error `onDuplicate` chooses. Without it, it is an
 *   `InternalError`, because the API gives clients no other duplicate (see `DataErrorOptions`).
 * - A schema validation failure becomes a `ValidationFailedError` that names every field.
 * - An error that is already an `ApplicationError` is returned as it is.
 * - Every other failure is returned unchanged, so the central error handler reports it as
 *   `INTERNAL_ERROR`. That covers a strictness failure, a cast failure, and a bulk write, which
 *   are defects, and a database that is unreachable at runtime. The mapping of that last case to
 *   `503 SERVICE_UNAVAILABLE` (`ARCHITECTURE_DESIGN.md` Section 12.2) belongs to Milestone 5.2,
 *   the first request path that reaches the database. It is not part of Milestone 4.1.
 *
 * The result carries a `cause` that names the fields and never the rejected values.
 */
export function translateDataError(error: unknown, options: DataErrorOptions = {}): unknown {
  if (error instanceof ApplicationError) return error;
  if (isDuplicateKeyError(error)) return translateDuplicateKey(error, options);
  if (error instanceof mongoose.Error.ValidationError) return translateValidation(error);
  return error;
}

/**
 * Runs one data operation and throws its failure translated. Repositories wrap every operation in
 * it, reads included, so one place decides how a data failure leaves the layer:
 * `translateDataErrors(() => Model.create(fields), { onDuplicate })`.
 */
export async function translateDataErrors<T>(
  operation: () => PromiseLike<T>,
  options?: DataErrorOptions,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw translateDataError(error, options);
  }
}
