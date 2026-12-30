import { getValidated, validateRequest } from '#middleware/validate-request';
import {
  createSettingsController,
  type SettingsControllerDependencies,
} from './settings.controller.js';
import { updateSettingsSchemas } from './settings.schema.js';
import type { RouteGroups } from '../../route-groups.js';

/** The path of PUB-SET-01 in the public group: `GET /api/v1/settings`. */
export const PUBLIC_SETTINGS_ROUTE = '/settings';
/** The path of ADM-SET-01 and ADM-SET-02 in the admin group: `/api/v1/admin/settings`. */
export const ADMIN_SETTINGS_ROUTE = '/settings';

/**
 * Attaches the Settings endpoints (API_DESIGN.md Sections 6.1 and 7.9). The routes stay thin: each
 * one names its path and hands over to the controller.
 *
 * - PUB-SET-01 is in the public group. It needs no session and no cross-site check, and the
 *   public read limit counts it. It is also the target of the external availability check
 *   (TD-042).
 * - ADM-SET-01 and ADM-SET-02 are in the admin group, which was created with the session check
 *   and then the cross-site check as its first two layers. Nothing is attached to them here: a
 *   route that attached its own copy could be written without one, and this one cannot. The
 *   admin group's responses are `no-store` as a whole (TD-037).
 * - ADM-SET-02 validates the body (step 7) before the controller runs.
 *
 * There is no create and no delete: the one Setting is made by the operations tool (M4.4).
 */
export function registerSettingsRoutes(
  { publicRoutes, adminRoutes }: Pick<RouteGroups, 'publicRoutes' | 'adminRoutes'>,
  dependencies: SettingsControllerDependencies,
): void {
  const controller = createSettingsController(dependencies);

  publicRoutes.get(PUBLIC_SETTINGS_ROUTE, (_request, response) => controller.readPublic(response));

  adminRoutes.get(ADMIN_SETTINGS_ROUTE, (_request, response) => controller.readForAdmin(response));

  adminRoutes.patch(
    ADMIN_SETTINGS_ROUTE,
    validateRequest(updateSettingsSchemas),
    (_request, response) =>
      controller.update(response, getValidated<typeof updateSettingsSchemas>(response).body),
  );
}
