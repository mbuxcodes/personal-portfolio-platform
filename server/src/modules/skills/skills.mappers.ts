import { mapItems, type Mapper } from '#utils/mapper';

/** What the public mappers read. There is no identifier and no time here on purpose. */
export interface PublicSkillSource {
  readonly name: string;
  readonly level?: string;
}

export interface SkillGroupSource {
  readonly category: string;
  readonly skills: readonly PublicSkillSource[];
}

export interface AdminSkillSource extends PublicSkillSource {
  readonly _id: { toString(): string };
  readonly category: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** A skill inside a public group (`API_DESIGN.md` Section 6.3). */
export interface PublicSkillView {
  name: string;
  level: string | null;
}

export interface PublicSkillGroupView {
  category: string;
  skills: PublicSkillView[];
}

/** ADM-SKL-01 to ADM-SKL-04 (`API_DESIGN.md` Section 7.3). */
export interface AdminSkillView extends PublicSkillView {
  id: string;
  category: string;
  createdAt: string;
  updatedAt: string;
}

export const toPublicSkill: Mapper<PublicSkillSource, PublicSkillView> = (skill) => ({
  name: skill.name,
  level: skill.level ?? null,
});

export const toPublicSkillGroup: Mapper<SkillGroupSource, PublicSkillGroupView> = (group) => ({
  category: group.category,
  skills: mapItems(toPublicSkill)(group.skills),
});

export const toAdminSkill: Mapper<AdminSkillSource, AdminSkillView> = (skill) => ({
  id: skill._id.toString(),
  name: skill.name,
  category: skill.category,
  level: skill.level ?? null,
  createdAt: skill.createdAt.toISOString(),
  updatedAt: skill.updatedAt.toISOString(),
});
