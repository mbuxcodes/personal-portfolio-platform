import mongoose, { type SchemaOptions } from 'mongoose';

/**
 * The data conventions of the project (TD-014, as amended in M4.1).
 *
 * - Strict schemas: writing a field the schema does not declare is an error, never a silent drop.
 * - Strict queries: filtering on a field the schema does not declare is an error. The library's
 *   other setting, `strictQuery: true`, removes the unknown field from the filter, so a misspelled
 *   filter in `deleteMany` or `updateMany` would quietly act on every record.
 * - Created and updated times are kept by the library on every entity, as `createdAt` and
 *   `updatedAt`. They are stored as BSON dates, which are always UTC, and are serialized as ISO
 *   8601 text ending in `Z`. No code converts them to a local time zone.
 * - The internal version marker (`__v`) stays in the database, where it protects arrays against
 *   concurrent edits. Documents serialize without it, and repositories remove it from the plain
 *   records they return (see `plain-record.ts`). A raw driver read or an unconverted `.lean()`
 *   result still carries it: the repository convention is what keeps it from leaving the data layer.
 *
 * A strictness failure is a defect in the server, not a mistake by a client, so it is not
 * translated: the central error handler reports it as `INTERNAL_ERROR` and logs the detail.
 *
 * Business rules never live in schema hooks. They stay in services (TD-014).
 */
const STRICTNESS = { strict: 'throw', strictQuery: 'throw' } as const;

/**
 * The options every schema in the project is built with:
 * `new Schema(definition, schemaOptions())`. This is the authoritative place for the conventions,
 * because models are compiled when their files are imported, before the server connects. A schema
 * that needs one more option, such as a fixed collection name, spreads this result and adds it.
 */
export function schemaOptions(): SchemaOptions {
  return {
    ...STRICTNESS,
    timestamps: true,
    toJSON: { versionKey: false },
    toObject: { versionKey: false },
  };
}

/**
 * Sets the same strictness as the library-wide default, for anything created without
 * `schemaOptions()` after it runs. The connection module calls it when it connects. It is safe to
 * call more than once.
 */
export function applyMongooseConventions(): void {
  mongoose.set('strict', STRICTNESS.strict);
  mongoose.set('strictQuery', STRICTNESS.strictQuery);
}

/**
 * The comparison rule for unique indexes that ignore letter case (TD-033, DV-008). Locale `en` with
 * strength 2 treats "Node" and "node" as the same value, and still tells "e" and "é" apart.
 *
 * Use it on the index, as `schema.index(fields, { unique: true, collation: ... })`, and on every
 * query that must use that index, as `query.collation(...)`. A query with a different rule cannot
 * use the index.
 */
export function caseInsensitiveCollation(): { locale: string; strength: number } {
  return { locale: 'en', strength: 2 };
}
