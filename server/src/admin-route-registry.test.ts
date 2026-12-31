import express, { Router } from 'express';
import { describe, expect, it } from 'vitest';
import { createSessionGuard } from '#middleware/session-guard';
import { createAuthService } from '#modules/auth/auth.service';
import { createApp } from './app.js';
import { registerAllRoutes } from './register-routes.js';
import {
  ADMIN_GROUP_PATH,
  API_BASE_PATH,
  AUTH_GROUP_PATH,
  type RouteGroups,
} from './route-groups.js';
import {
  findUnprotectedAdminRoutes,
  listAdminRoutes,
  listRegisteredRoutes,
} from '../test/admin-route-registry.js';
import { createMemoryLogger } from '../test/memory-logger.js';
import { unusedSettingService } from '../test/unused-setting-service.js';
import { unusedSkillService } from '../test/unused-skill-service.js';
import { createTestPipelineConfig } from '../test/pipeline-config.js';

/**
 * The route-registry protection test (M5.3, ARCHITECTURE_DESIGN.md Section 10.2).
 *
 * It builds the application the way the process does, through `registerAllRoutes`, so every module
 * that is registered there is in the registry without this file being touched. It then reads the
 * router tree, takes every route whose full address is under `/api/v1/admin`, and asserts that each
 * one refuses a request with no session. There is no list of routes and no list of exceptions in
 * this file. Until a real admin module exists, the stand-in routes below take its place. They live
 * in this test only and are never registered by the server.
 *
 * No database is needed: a request with no credential is refused before any User is read.
 */

const SITE = createTestPipelineConfig().siteUrl;
const SESSION = {
  accessTokenSecret: 'test-access-secret-0123456789abcdef',
  refreshTokenSecret: 'test-refresh-secret-fedcba9876543210',
  accessTokenTtlSeconds: 900,
  inactivityLimitSeconds: 7200,
  maxLifetimeSeconds: 86_400,
};

const ok = (_request: unknown, response: { send(body: string): void }) => void response.send('ok');

/** What a future admin module would register: plain, parameterized, nested, and all-method routes. */
function registerStandIns({ adminRoutes }: RouteGroups): void {
  adminRoutes.get('/stand-in', ok);
  adminRoutes.post('/stand-in', ok);
  adminRoutes.route('/stand-in/:id').get(ok).put(ok).patch(ok).delete(ok);
  adminRoutes.all('/stand-in-any', ok);

  const nested = Router();
  nested.get('/leaf', ok);
  nested.post('/leaf/:leafId/children/:childId', ok);
  const deeper = Router();
  deeper.delete('/deepest', ok);
  nested.use('/deeper', deeper);
  adminRoutes.use('/stand-in-nested', nested);
}

function buildApp(extra?: (groups: RouteGroups) => void) {
  const memory = createMemoryLogger();
  const userService = {
    authenticate: () => Promise.reject(new Error('not used')),
    findSessionUser: () => Promise.resolve(null),
    endSessions: () => Promise.reject(new Error('not used')),
    changePassword: () => Promise.reject(new Error('not used')),
  };
  const authService = createAuthService({ userService, session: SESSION });
  const app = createApp({
    logger: memory.logger,
    trustProxyHops: 0,
    pipeline: createTestPipelineConfig(),
    sessionGuard: createSessionGuard({ authService, logger: memory.logger }),
    registerRoutes: (groups, protections) => {
      registerAllRoutes(groups, protections, {
        authService,
        settingService: unusedSettingService,
        skillService: unusedSkillService,
        logger: memory.logger,
      });
      registerStandIns(groups);
      extra?.(groups);
    },
  });
  return app;
}

describe('admin route registry', () => {
  it('refuses every route under /admin when no session is presented', async () => {
    const unprotected = await findUnprotectedAdminRoutes(buildApp(), {
      adminPath: ADMIN_GROUP_PATH,
      origin: SITE,
    });

    expect(unprotected).toEqual([]);
  });

  it('really enumerates the routes: it finds each stand-in, with its full address and methods', () => {
    const found = listAdminRoutes(buildApp(), ADMIN_GROUP_PATH);

    const summary = found.map(({ pattern, methods }) => `${methods.join('+')} ${pattern}`);
    expect(summary).toEqual(
      expect.arrayContaining([
        `GET ${ADMIN_GROUP_PATH}/stand-in`,
        `POST ${ADMIN_GROUP_PATH}/stand-in`,
        `GET+PUT+PATCH+DELETE ${ADMIN_GROUP_PATH}/stand-in/:id`,
        `GET+POST+PUT+PATCH+DELETE ${ADMIN_GROUP_PATH}/stand-in-any`,
        `GET ${ADMIN_GROUP_PATH}/stand-in-nested/leaf`,
        `POST ${ADMIN_GROUP_PATH}/stand-in-nested/leaf/:leafId/children/:childId`,
        `DELETE ${ADMIN_GROUP_PATH}/stand-in-nested/deeper/deepest`,
      ]),
    );
    expect(found.every(({ pattern }) => pattern.startsWith(`${ADMIN_GROUP_PATH}/`))).toBe(true);
  });

  it('does not count routes of other groups as admin routes, but does see them', () => {
    const app = buildApp();
    const everything = listRegisteredRoutes(app).map(({ pattern }) => pattern);

    expect(everything).toEqual(
      expect.arrayContaining([
        `${AUTH_GROUP_PATH}/login`,
        `${AUTH_GROUP_PATH}/refresh`,
        `${AUTH_GROUP_PATH}/me`,
      ]),
    );
    const admin = listAdminRoutes(app, ADMIN_GROUP_PATH).map(({ pattern }) => pattern);
    expect(admin.some((pattern) => pattern.startsWith(AUTH_GROUP_PATH))).toBe(false);
  });

  it('protects a route that is added to the wrong group at an admin address', async () => {
    const app = buildApp(({ publicRoutes }) => {
      publicRoutes.get('/admin/misplaced', ok);
    });

    const misplaced = listAdminRoutes(app, ADMIN_GROUP_PATH).find(({ pattern }) =>
      pattern.endsWith('/admin/misplaced'),
    );
    expect(misplaced?.path).toBe(`${API_BASE_PATH}/admin/misplaced`);
    expect(
      await findUnprotectedAdminRoutes(app, { adminPath: ADMIN_GROUP_PATH, origin: SITE }),
    ).toEqual([]);
  });

  it('refuses an admin address that matches no route, like a protected one', async () => {
    const app = buildApp();
    const { default: request } = await import('supertest');

    const response = await request(app).get(`${ADMIN_GROUP_PATH}/never-registered`).expect(401);

    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });
});

describe('the registry test detects an unprotected route', () => {
  /** An application with no default deny, which is what the registry test exists to catch. */
  function unguardedApp(register: (router: express.Router) => void) {
    const app = express();
    const router = Router();
    register(router);
    app.use(ADMIN_GROUP_PATH, router);
    return app;
  }

  it('reports a plain route with no guard', async () => {
    const app = unguardedApp((router) => router.get('/open', ok));

    const found = await findUnprotectedAdminRoutes(app, {
      adminPath: ADMIN_GROUP_PATH,
      origin: SITE,
    });

    expect(found).toEqual([
      { method: 'GET', path: `${ADMIN_GROUP_PATH}/open`, status: 200, code: undefined },
    ]);
  });

  it('reports a nested route, a parameterized route, and an all-method route', async () => {
    const app = unguardedApp((router) => {
      const nested = Router();
      nested.post('/child/:id', ok);
      router.use('/nested', nested);
      router.all('/any', ok);
    });

    const found = await findUnprotectedAdminRoutes(app, {
      adminPath: ADMIN_GROUP_PATH,
      origin: SITE,
    });

    expect(found.map(({ method, path }) => `${method} ${path}`).sort()).toEqual(
      [
        `POST ${ADMIN_GROUP_PATH}/nested/child/x`,
        ...['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map(
          (method) => `${method} ${ADMIN_GROUP_PATH}/any`,
        ),
      ].sort(),
    );
  });

  it('reports a handler mounted at an admin address, not only routes', async () => {
    const app = unguardedApp((router) => router.use('/mounted', ok));

    const found = await findUnprotectedAdminRoutes(app, {
      adminPath: ADMIN_GROUP_PATH,
      origin: SITE,
    });

    expect(found.length).toBeGreaterThan(0);
    expect(found.every(({ path }) => path === `${ADMIN_GROUP_PATH}/mounted`)).toBe(true);
  });

  it('reports a route whose guard answers with the wrong refusal', async () => {
    const app = unguardedApp((router) => {
      router.use(
        (_request, response) => void response.status(401).json({ error: { code: 'OTHER' } }),
      );
      router.get('/odd', ok);
    });

    const found = await findUnprotectedAdminRoutes(app, {
      adminPath: ADMIN_GROUP_PATH,
      origin: SITE,
    });

    expect(found).toEqual([
      { method: 'GET', path: `${ADMIN_GROUP_PATH}/odd`, status: 401, code: 'OTHER' },
    ]);
  });

  it('never skips what it cannot read: an address form it does not understand throws', () => {
    const app = unguardedApp((router) => router.get(/^\/regex-route$/, ok));

    expect(() => listAdminRoutes(app, ADMIN_GROUP_PATH)).toThrow(/cannot read/);
  });

  it('throws for an optional or wildcard address instead of testing a guess', () => {
    for (const address of ['/files/*path', '/items{/:id}']) {
      const app = unguardedApp((router) => router.get(address, ok));
      expect(() => listAdminRoutes(app, ADMIN_GROUP_PATH)).toThrow(/cannot read/);
    }
  });
});
