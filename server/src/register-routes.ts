import type { AppOptions } from './app.js';
import { registerAuthRoutes } from '#modules/auth/auth.routes';
import type { AuthControllerDependencies } from '#modules/auth/auth.controller';
import type { SettingsControllerDependencies } from '#modules/settings/settings.controller';
import { registerSettingsRoutes } from '#modules/settings/settings.routes';
import type { SkillsControllerDependencies } from '#modules/skills/skills.controller';
import { registerSkillsRoutes } from '#modules/skills/skills.routes';

/**
 * What the modules' routes are built from. A module that is added to `registerAllRoutes` adds what
 * it needs here, so a test that builds the application the way the process does cannot compile
 * until it supplies it.
 */
export type RouteServices = AuthControllerDependencies &
  SettingsControllerDependencies &
  SkillsControllerDependencies;

/**
 * The one place where every module attaches its routes to the groups. The process entry and the
 * route-registry test (`admin-route-registry.test.ts`) both build the application through it, so a
 * module that is added here is covered by the registry test without anything else being touched.
 */
export function registerAllRoutes(
  ...[groups, protections, services]: [
    ...Parameters<NonNullable<AppOptions['registerRoutes']>>,
    RouteServices,
  ]
): void {
  registerAuthRoutes(groups, protections, services);
  registerSettingsRoutes(groups, services);
  registerSkillsRoutes(groups, services);
}
