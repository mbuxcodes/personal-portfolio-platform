import mongoose, { Schema } from 'mongoose';
import { nullMeansAbsent, requiredText } from '#database/data-rules';
import { caseInsensitiveCollation, schemaOptions } from '#database/mongoose-conventions';

/** The fixed set of proficiency labels (`API_DESIGN.md` Sections 6.3 and 7.3). */
export const SKILL_LEVELS = ['beginner', 'intermediate', 'advanced', 'expert'] as const;

export type SkillLevel = (typeof SKILL_LEVELS)[number];

// Limits in characters, from `DATABASE_DESIGN.md` Section 6.3.
export const SKILL_LIMITS = { name: 100, category: 50 } as const;

/** The Skill entity of Section 6.3. Common fields are added by the library. */
export interface SkillFields {
  name: string;
  category: string;
  level?: SkillLevel;
}

const skillSchema = new Schema<SkillFields>(
  {
    name: requiredText(SKILL_LIMITS.name),
    category: requiredText(SKILL_LIMITS.category),
    level: { type: String, enum: SKILL_LEVELS, set: nullMeansAbsent },
  },
  schemaOptions(),
);

// DV-008, TD-033: a name is used once per category, whatever its letter case. The index is what
// stops two simultaneous creations. Category comes first, so it also serves the list order.
skillSchema.index(
  { category: 1, name: 1 },
  { unique: true, collation: caseInsensitiveCollation() },
);

export const SkillModel = mongoose.model('Skill', skillSchema);
