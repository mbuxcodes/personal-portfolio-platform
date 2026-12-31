import type { ContentChangeTracker } from '#modules/settings/settings.change-tracking.service';
import {
  DUPLICATE_SKILL_DETAILS,
  type SkillChanges,
  type SkillLevel,
  type SkillRecord,
  type SkillRepository,
} from '#modules/skills/skills.repository';
import { DuplicateSkillError, NotFoundError } from '#utils/application-error';
import type { AdminAction, AuditLog } from '#utils/audit-log';

/** The part of the Skill repository that this service uses. */
export type SkillStore = Pick<
  SkillRepository,
  | 'create'
  | 'findAll'
  | 'findById'
  | 'findByNameAndCategory'
  | 'findOldestInCategory'
  | 'update'
  | 'delete'
>;

/** ADM-SKL-02, as the request schema parsed it. */
export interface SkillInput {
  name: string;
  category: string;
  level?: SkillLevel | null;
}

/** ADM-SKL-04. A field that is left out is not changed. `null` removes the level. */
export type SkillUpdate = Partial<SkillInput>;

/** One category and its skills, in display order. */
export interface SkillGroup {
  category: string;
  skills: SkillRecord[];
}

export interface GroupedSkills {
  groups: SkillGroup[];
  /** The number of skills, not of categories (`API_DESIGN.md` Section 6.3). */
  totalItems: number;
}

/**
 * Groups records that are already in display order. Categories that differ only in letter case
 * are one category. The service reuses spellings, so two of them can exist only when two new
 * spellings of a new category were saved at the same moment. The first one in order names it.
 */
function groupByCategory(records: readonly SkillRecord[]): SkillGroup[] {
  const groups = new Map<string, SkillGroup>();
  for (const record of records) {
    const key = record.category.toLowerCase();
    const group = groups.get(key);
    if (group === undefined) groups.set(key, { category: record.category, skills: [record] });
    else group.skills.push(record);
  }
  return [...groups.values()];
}

/**
 * The service of Skill. It holds the rules: text is trimmed, a category that already exists keeps
 * its spelling, a name is used once per category, the public list is grouped, and every
 * successful write is recorded in the `skills` area (ADR-24).
 *
 * The duplicate check here gives the ordinary case a clear answer before anything is written. It
 * cannot stop two simultaneous requests: the unique index does that, and the repository reports
 * it as the same error.
 */
export function createSkillService(store: SkillStore, changeTracker: ContentChangeTracker) {
  const required = (record: SkillRecord | null): SkillRecord => {
    if (record === null) throw new NotFoundError();
    return record;
  };

  /**
   * The spelling to store for a category (`API_DESIGN.md` Section 7.3). The record being changed
   * is not counted, so the only skill of a category can correct its letter case.
   */
  const spellingOf = async (category: string, excludedId?: string): Promise<string> =>
    (await store.findOldestInCategory(category, excludedId))?.category ?? category;

  const requireUnused = async (name: string, category: string, excludedId?: string) => {
    if ((await store.findByNameAndCategory(name, category, excludedId)) !== null) {
      throw new DuplicateSkillError(DUPLICATE_SKILL_DETAILS);
    }
  };

  /** Runs after a successful write. `recordChange` never throws (ADR-24). */
  const recordWrite = async (action: AdminAction, resourceId: string, auditLog: AuditLog) => {
    await changeTracker.recordChange('skills');
    auditLog.adminChange({ action, resourceType: 'skill', resourceId });
  };

  return {
    /** PUB-SKL-01. */
    async listGrouped(): Promise<GroupedSkills> {
      const records = await store.findAll();
      return { groups: groupByCategory(records), totalItems: records.length };
    },

    /** ADM-SKL-01: the flat list, by category and then name. */
    async list(): Promise<SkillRecord[]> {
      return store.findAll();
    },

    /** ADM-SKL-03. @throws NotFoundError */
    async read(id: string): Promise<SkillRecord> {
      return required(await store.findById(id));
    },

    /** ADM-SKL-02. @throws DuplicateSkillError */
    async create(input: SkillInput, auditLog: AuditLog): Promise<SkillRecord> {
      const name = input.name.trim();
      const category = await spellingOf(input.category.trim());
      await requireUnused(name, category);

      const created = await store.create({ name, category, level: input.level });
      await recordWrite('create', created._id.toString(), auditLog);
      return created;
    },

    /**
     * ADM-SKL-04. A request that gives no field changes and records nothing.
     * @throws NotFoundError
     * @throws DuplicateSkillError
     */
    async update(id: string, update: SkillUpdate, auditLog: AuditLog): Promise<SkillRecord> {
      const current = required(await store.findById(id));

      const changes: SkillChanges = {};
      if (update.name !== undefined) changes.name = update.name.trim();
      if (update.category !== undefined) {
        changes.category = await spellingOf(update.category.trim(), id);
      }
      if (update.level !== undefined) changes.level = update.level;
      if (Object.keys(changes).length === 0) return current;

      if (changes.name !== undefined || changes.category !== undefined) {
        await requireUnused(changes.name ?? current.name, changes.category ?? current.category, id);
      }

      const updated = required(await store.update(id, changes));
      await recordWrite('update', id, auditLog);
      return updated;
    },

    /** ADM-SKL-05. @throws NotFoundError */
    async remove(id: string, auditLog: AuditLog): Promise<void> {
      if (!(await store.delete(id))) throw new NotFoundError();
      await recordWrite('delete', id, auditLog);
    },
  };
}

export type SkillService = ReturnType<typeof createSkillService>;
