import { getValidated, validateRequest } from '#middleware/validate-request';
import { createSkillsController, type SkillsControllerDependencies } from './skills.controller.js';
import {
  createSkillSchemas,
  listSkillsSchemas,
  skillByIdSchemas,
  updateSkillSchemas,
} from './skills.schema.js';
import type { RouteGroups } from '../../route-groups.js';

/** PUB-SKL-01, in the public group: `GET /api/v1/skills`. */
export const PUBLIC_SKILLS_ROUTE = '/skills';
/** ADM-SKL-01 and ADM-SKL-02, in the admin group. */
export const ADMIN_SKILLS_ROUTE = '/skills';
/** ADM-SKL-03 to ADM-SKL-05, in the admin group. */
export const ADMIN_SKILL_ROUTE = '/skills/:id';

/**
 * Attaches the Skills endpoints (`API_DESIGN.md` Sections 6.3 and 7.3). The session and
 * cross-site checks belong to the admin group, so no route attaches them.
 */
export function registerSkillsRoutes(
  { publicRoutes, adminRoutes }: Pick<RouteGroups, 'publicRoutes' | 'adminRoutes'>,
  dependencies: SkillsControllerDependencies,
): void {
  const controller = createSkillsController(dependencies);

  publicRoutes.get(PUBLIC_SKILLS_ROUTE, validateRequest(listSkillsSchemas), (_request, response) =>
    controller.listPublic(response),
  );

  adminRoutes.get(ADMIN_SKILLS_ROUTE, validateRequest(listSkillsSchemas), (_request, response) =>
    controller.list(response),
  );

  adminRoutes.post(ADMIN_SKILLS_ROUTE, validateRequest(createSkillSchemas), (_request, response) =>
    controller.create(response, getValidated<typeof createSkillSchemas>(response).body),
  );

  adminRoutes.get(ADMIN_SKILL_ROUTE, validateRequest(skillByIdSchemas), (_request, response) =>
    controller.read(response, getValidated<typeof skillByIdSchemas>(response).params.id),
  );

  adminRoutes.patch(
    ADMIN_SKILL_ROUTE,
    validateRequest(updateSkillSchemas),
    (_request, response) => {
      const { params, body } = getValidated<typeof updateSkillSchemas>(response);
      return controller.update(response, params.id, body);
    },
  );

  adminRoutes.delete(ADMIN_SKILL_ROUTE, validateRequest(skillByIdSchemas), (_request, response) =>
    controller.remove(response, getValidated<typeof skillByIdSchemas>(response).params.id),
  );
}
