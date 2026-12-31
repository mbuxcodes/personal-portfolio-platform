import type { SkillsControllerDependencies } from '../src/modules/skills/skills.controller.js';

const unused = () => Promise.reject(new Error('The Skill service is not used in this test'));

/**
 * A Skills service for tests that build the whole application but are not about Skills. See
 * `unused-setting-service.ts`.
 */
export const unusedSkillService: SkillsControllerDependencies['skillService'] = {
  listGrouped: unused,
  list: unused,
  read: unused,
  create: unused,
  update: unused,
  remove: unused,
};
