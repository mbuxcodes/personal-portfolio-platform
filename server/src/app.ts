import express, { type Express, type RequestHandler } from 'express';
import { createErrorHandler } from '#middleware/error-handler';
import { installPipeline, type PipelineConfig, type RouteProtections } from '#middleware/pipeline';
import { createUnmatchedRouteHandler } from '#middleware/unmatched-route';
import type { Logger } from '#utils/logger';
import {
  ADMIN_GROUP_PATH,
  API_BASE_PATH,
  AUTH_GROUP_PATH,
  createRouteGroups,
  type RouteGroups,
} from './route-groups.js';

export interface AppOptions {
  /** Where request entries are written. Each request gets a child logger that carries its identifier. */
  logger: Logger;
  /**
   * How many proxy steps in front of the server are trusted to report the client address (TD-027).
   * It must equal the number of proxies of the hosting platform between the visitor and this
   * server. Too low, and every visitor shares the proxy's address, so one visitor can exhaust a
   * rate limit for everyone, and secure-transport detection fails. Too high, and a visitor can
   * choose their own address by sending the forwarded header. It is never `true` ("trust all").
   */
  trustProxyHops: number;
  /** What the shared pipeline reads from configuration: limits, site address, environment. */
  pipeline: PipelineConfig;
  /**
   * The session check of step 5. It is required, so an application cannot be built without one:
   * the admin group is created with it as its first layer (default deny, ARCHITECTURE_DESIGN.md
   * Section 10.2). Production passes the guard made by `createSessionGuard`.
   */
  sessionGuard: RequestHandler;
  /**
   * Where modules attach their routes to the groups. Tests use it for test-only routes.
   * It also receives the protections that routes attach themselves: the stricter rate limits and the
   * cross-site check.
   */
  registerRoutes?: (groups: RouteGroups, protections: RouteProtections) => void;
}

/**
 * Builds the configured Express application. It never listens and has no effect at import time,
 * so tests mount it directly and the process entry decides when to listen.
 *
 * The shared request pipeline of ARCHITECTURE_DESIGN.md Section 7.3 is installed here, in order, by
 * `installPipeline`. The session check (step 5) and the cross-site check (step 6) are not installed
 * for every request: the admin group is created with both (`createRouteGroups`), and the routes
 * outside it that need one attach it themselves. After the routes come the
 * answer for a request that no route handled (404 or 405) and the central error handler (step 10),
 * in that order, so both are always last.
 */
export function createApp({
  logger,
  trustProxyHops,
  pipeline,
  sessionGuard,
  registerRoutes,
}: AppOptions): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', trustProxyHops);

  // Steps 1 to 4 of the pipeline (Section 7.3), plus compression and cookie parsing.
  const protections = installPipeline(app, {
    logger,
    config: pipeline,
    groupPaths: { auth: AUTH_GROUP_PATH, admin: ADMIN_GROUP_PATH },
    sessionGuard,
  });

  // The admin group exists with its protections before any module can reach it.
  const groups = createRouteGroups(protections);
  registerRoutes?.(groups, protections);

  // Most specific first, so the public group at the base path never shadows the others.
  const mounts = [
    { pathPrefix: AUTH_GROUP_PATH, router: groups.authRoutes },
    { pathPrefix: ADMIN_GROUP_PATH, router: groups.adminRoutes },
    { pathPrefix: API_BASE_PATH, router: groups.publicRoutes },
  ];
  for (const { pathPrefix, router } of mounts) app.use(pathPrefix, router);

  // Nothing above handled the request: 404 or 405. Then every failure leaves through one handler.
  app.use(createUnmatchedRouteHandler(mounts));
  app.use(createErrorHandler({ logger }));

  return app;
}
