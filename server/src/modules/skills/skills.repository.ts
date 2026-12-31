import mongoose, { type Types } from 'mongoose';
import { translateDataErrors, type DuplicateTranslator } from '#database/data-errors';
import { caseInsensitiveCollation } from '#database/mongoose-conventions';
import { toPlainRecord, toPlainRecords, type PlainRecord } from '#database/plain-record';
import { SkillModel, type SkillFields, type SkillLevel } from '#modules/skills/skills.model';
import { DuplicateSkillError, type ErrorDetail } from '#utils/application-error';

export type SkillRecord = PlainRecord<SkillFields, Types.ObjectId>;
export type { SkillLevel } from '#modules/skills/skills.model';

/** What a new Skill stores. */
export interface NewSkill {
  name: string;
  category: string;
  level?: SkillLevel | null;
}

/** A change to a Skill. A field that is left out is not changed. `null` removes the level. */
export type SkillChanges = Partial<NewSkill>;

/** The field a duplicate is reported at, by the service's own check and by the index alike. */
export const DUPLICATE_SKILL_DETAILS: readonly ErrorDetail[] = [
  { field: 'name', code: 'DUPLICATE', message: 'This category already has a skill of this name.' },
];

const onDuplicate: DuplicateTranslator = ({ cause }) =>
  new DuplicateSkillError(DUPLICATE_SKILL_DETAILS, { cause });

const toSkillRecord = (source: object): SkillRecord =>
  toPlainRecord<SkillFields, Types.ObjectId>(source);

/** A filter that leaves one record out, or nothing when there is none to leave out. */
const otherThan = (id: string | undefined) => (id === undefined ? {} : { _id: { $ne: id } });

/**
 * The thin repository of Skill (`DATABASE_DESIGN.md` Section 6.3). Queries and writes only: no
 * business rule. Every query that compares a name or a category uses the collation of the unique
 * index, so it ignores letter case in the same way the index does (TD-033).
 */
export function createSkillRepository() {
  return {
    /** @throws DuplicateSkillError when the unique index refuses the record. */
    async create(fields: NewSkill): Promise<SkillRecord> {
      const { level, ...required } = fields;
      const created = await translateDataErrors(
        () => SkillModel.create({ ...required, level: level ?? undefined }),
        { onDuplicate },
      );
      return toSkillRecord(created);
    },

    /**
     * Every skill, by category and then by name, both alphabetical without regard to letter case.
     * The pair is unique under the same comparison, so the order has no ties.
     */
    async findAll(): Promise<SkillRecord[]> {
      const found = await translateDataErrors(() =>
        SkillModel.find()
          .collation(caseInsensitiveCollation())
          .sort({ category: 1, name: 1 })
          .lean(),
      );
      return toPlainRecords<SkillFields, Types.ObjectId>(found);
    },

    async findById(id: string): Promise<SkillRecord | null> {
      const found = await translateDataErrors(() => SkillModel.findById(id).lean());
      return found === null ? null : toSkillRecord(found);
    },

    /** The skill with this name in this category, ignoring letter case. */
    async findByNameAndCategory(
      name: string,
      category: string,
      excludedId?: string,
    ): Promise<SkillRecord | null> {
      const found = await translateDataErrors(() =>
        SkillModel.findOne({ name, category, ...otherThan(excludedId) })
          .collation(caseInsensitiveCollation())
          .lean(),
      );
      return found === null ? null : toSkillRecord(found);
    },

    /** The oldest skill whose category matches, ignoring letter case. */
    async findOldestInCategory(category: string, excludedId?: string): Promise<SkillRecord | null> {
      const found = await translateDataErrors(() =>
        SkillModel.findOne({ category, ...otherThan(excludedId) })
          .collation(caseInsensitiveCollation())
          .sort({ createdAt: 1, _id: 1 })
          .lean(),
      );
      return found === null ? null : toSkillRecord(found);
    },

    /**
     * Applies a change and returns the Skill after it, or `null` when there is no such Skill,
     * including one that was removed while this change was being made.
     * @throws DuplicateSkillError when the unique index refuses the change.
     */
    async update(id: string, changes: SkillChanges): Promise<SkillRecord | null> {
      return translateDataErrors(
        async () => {
          const document = await SkillModel.findById(id);
          if (document === null) return null;
          for (const [field, value] of Object.entries(changes)) {
            if (value !== undefined) document.set(field, value);
          }
          try {
            await document.save();
          } catch (error) {
            if (error instanceof mongoose.Error.DocumentNotFoundError) return null;
            throw error;
          }
          return toSkillRecord(document);
        },
        { onDuplicate },
      );
    },

    /** Removes a Skill for good (BR-004). Returns whether there was one to remove. */
    async delete(id: string): Promise<boolean> {
      const result = await translateDataErrors(() => SkillModel.deleteOne({ _id: id }));
      return result.deletedCount === 1;
    },
  };
}

export type SkillRepository = ReturnType<typeof createSkillRepository>;

export const skillRepository = createSkillRepository();
