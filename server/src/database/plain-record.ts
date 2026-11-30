/**
 * The repository convention (TD-014, ADR-05, as amended in M4.1).
 *
 * A repository is thin: one per entity, with only the queries its services need. It holds no
 * business rule, such as visibility or publishing requirements, because those belong to services.
 * It never returns a library document. Every read uses `.lean()`, and every result, and every
 * record that a write returns, passes through `toPlainRecord`. Services, mappers, and tests then
 * only ever see plain data, with no methods, no change tracking, and no internal version marker.
 * Every repository operation runs through `translateDataErrors` (see `data-errors.ts`), so a data
 * layer failure leaves the repository as a typed application error where one is defined.
 *
 * Nothing enforces this. No lint rule or type can tell a repository that skipped
 * `toPlainRecord`, so the convention is checked in review (see the checklist of each entity
 * milestone) and demonstrated by the exemplar in `repository-conventions.test.ts`.
 */

/** What the data layer adds to every entity (`DATABASE_DESIGN.md` Section 6.0). */
export interface StoredFields<TId = unknown> {
  readonly _id: TId;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/**
 * A record as a repository hands it on: the entity's own fields plus the stored fields, and no
 * internal version marker. It describes the entity, so it does not depend on the library's
 * document or lean types.
 */
export type PlainRecord<TFields extends object, TId = unknown> = Readonly<TFields> &
  StoredFields<TId>;

interface Convertible {
  toObject(options?: { versionKey?: boolean }): object;
}

const isConvertible = (value: object): value is Convertible =>
  'toObject' in value && typeof value.toObject === 'function';

/**
 * Returns a plain copy of a lean result or of a hydrated document, without `__v`. The input is
 * never changed. The caller states the entity's field type, `toPlainRecord<ProjectFields>(found)`,
 * and the shape is trusted, not checked: the schema and the repository's own query decide it.
 * Nested values are copied only for a hydrated document, because a lean result is already plain.
 */
export function toPlainRecord<TFields extends object, TId = unknown>(
  source: object,
): PlainRecord<TFields, TId> {
  const data = isConvertible(source) ? source.toObject({ versionKey: false }) : source;
  const record: Record<string, unknown> = { ...data };
  delete record.__v;
  return record as unknown as PlainRecord<TFields, TId>;
}

export function toPlainRecords<TFields extends object, TId = unknown>(
  sources: readonly object[],
): PlainRecord<TFields, TId>[] {
  return sources.map((source) => toPlainRecord<TFields, TId>(source));
}
