import { z } from 'zod';

/**
 * Request validation of the Skills endpoints (`API_DESIGN.md` Sections 7.0 and 7.3). A schema
 * cannot import the model (ARCHITECTURE_DESIGN.md Section 7.2), so the limits and levels are
 * written here too, and `skills.schema.test.ts` fails if the two ever differ.
 */
export const SKILL_REQUEST_LIMITS = { name: 100, category: 50 } as const;
export const SKILL_REQUEST_LEVELS = ['beginner', 'intermediate', 'advanced', 'expert'] as const;

/** A text that cannot be blank. A blank value is `REQUIRED`. */
const text = (maximum: number) => z.string().trim().min(1, { abort: true }).max(maximum);

const name = text(SKILL_REQUEST_LIMITS.name);
const category = text(SKILL_REQUEST_LIMITS.category);
const level = z.enum(SKILL_REQUEST_LEVELS).nullable();

/** The path value of one skill. Anything else cannot identify a record, so it is `404`. */
const params = z.strictObject({ id: z.string().regex(/^[0-9a-f]{24}$/i) });

/** The lists take no query parameter, and an unknown one is never ignored (Section 10.2). */
export const listSkillsSchemas = { query: z.strictObject({}) };

export const skillByIdSchemas = { params };

export const createSkillSchemas = {
  body: z.strictObject({ name, category, level: level.optional() }),
};

export const updateSkillSchemas = {
  params,
  body: z.strictObject({
    name: name.optional(),
    category: category.optional(),
    level: level.optional(),
  }),
};

export type CreateSkillBody = z.output<typeof createSkillSchemas.body>;
export type UpdateSkillBody = z.output<typeof updateSkillSchemas.body>;
