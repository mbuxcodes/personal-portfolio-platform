import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createSessionGuard } from '#middleware/session-guard';
import { createAuthService } from '#modules/auth/auth.service';
import { createApp } from '../app.js';
import { registerAllRoutes } from '../register-routes.js';
import { ADMIN_GROUP_PATH, API_BASE_PATH, AUTH_GROUP_PATH } from '../route-groups.js';
import { createPipelineApp } from '../../test/pipeline-app.js';
import { createMemoryLogger } from '../../test/memory-logger.js';
import { unusedSettingService } from '../../test/unused-setting-service.js';
import { unusedSkillService } from '../../test/unused-skill-service.js';
import { createTestPipelineConfig } from '../../test/pipeline-config.js';

const SITE = createTestPipelineConfig().siteUrl;
const ok = (_req: unknown, res: { send: (body: string) => void }) => void res.send('ok');

function appWithProbes() {
  return createPipelineApp({
    registerRoutes: ({ authRoutes, adminRoutes, publicRoutes }) => {
      publicRoutes.get('/probe', ok);
      authRoutes.get('/probe', ok);
      adminRoutes.get('/probe', ok);
    },
  }).app;
}

describe('no-index on the API (TD-036)', () => {
  it.each([
    ['public', `${API_BASE_PATH}/probe`],
    ['auth', `${AUTH_GROUP_PATH}/probe`],
    ['admin', `${ADMIN_GROUP_PATH}/probe`],
  ])('a successful %s response says noindex', async (_group, path) => {
    const response = await request(appWithProbes()).get(path).expect(200);

    expect(response.headers['x-robots-tag']).toBe('noindex');
  });

  it.each([
    ['an unknown API address', 'get', `${API_BASE_PATH}/random-page`, 404],
    ['an unknown address in a future API version', 'get', '/api/v2/anything', 404],
    ['a wrong method', 'post', `${API_BASE_PATH}/probe`, 405],
    ['the API address space itself', 'get', '/api', 404],
  ] as const)('%s says noindex too', async (_name, method, path, status) => {
    const response = await request(appWithProbes())[method](path).set('Origin', SITE);

    expect(response.status).toBe(status);
    expect(response.headers['x-robots-tag']).toBe('noindex');
  });

  it('cannot be avoided by changing the case of the address', async () => {
    const response = await request(appWithProbes()).get('/API/V1/probe').expect(200);

    expect(response.headers['x-robots-tag']).toBe('noindex');
  });

  it('is not added to an address outside the API', async () => {
    const response = await request(appWithProbes()).get('/about');

    expect(response.headers).not.toHaveProperty('x-robots-tag');
  });
});

describe('no-store on authentication and admin responses (TD-037)', () => {
  it.each([
    ['auth', `${AUTH_GROUP_PATH}/probe`],
    ['admin', `${ADMIN_GROUP_PATH}/probe`],
  ])('a successful %s response is never stored', async (_group, path) => {
    const response = await request(appWithProbes()).get(path).expect(200);

    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('also covers the refusals of the groups: an unknown address and a wrong method', async () => {
    const app = appWithProbes();

    for (const [method, path, status] of [
      ['get', `${AUTH_GROUP_PATH}/missing`, 404],
      ['get', `${ADMIN_GROUP_PATH}/missing`, 404],
      ['post', `${ADMIN_GROUP_PATH}/probe`, 405],
    ] as const) {
      const response = await request(app)[method](path).set('Origin', SITE);
      expect(response.status).toBe(status);
      expect(response.headers['cache-control']).toBe('no-store');
    }
  });

  it('does not change the public API, whose reads are revalidated by their own rule', async () => {
    const response = await request(appWithProbes()).get(`${API_BASE_PATH}/probe`).expect(200);

    expect(response.headers['cache-control']).not.toBe('no-store');
  });

  it('does not match an address that only starts with a group name', async () => {
    const app = createPipelineApp({
      registerRoutes: ({ publicRoutes }) => {
        publicRoutes.get('/administrators', ok);
        publicRoutes.get('/authors', ok);
      },
    }).app;

    for (const path of [`${API_BASE_PATH}/administrators`, `${API_BASE_PATH}/authors`]) {
      const response = await request(app).get(path).expect(200);
      expect(response.headers['cache-control']).not.toBe('no-store');
    }
  });
});

describe('the real authentication endpoints and the admin group', () => {
  const session = {
    accessTokenSecret: 'test-access-secret-0123456789abcdef',
    refreshTokenSecret: 'test-refresh-secret-fedcba9876543210',
    accessTokenTtlSeconds: 900,
    inactivityLimitSeconds: 7200,
    maxLifetimeSeconds: 86_400,
  };

  /** The application as the process builds it, with a user service that is never reached. */
  function buildRealApp() {
    const memory = createMemoryLogger();
    const userService = {
      authenticate: () => Promise.reject(new Error('not used')),
      findSessionUser: () => Promise.resolve(null),
      endSessions: () => Promise.reject(new Error('not used')),
      changePassword: () => Promise.reject(new Error('not used')),
    };
    const authService = createAuthService({ userService, session });
    return createApp({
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
      },
    });
  }

  it.each([
    ['post', `${AUTH_GROUP_PATH}/login`, 422],
    ['get', `${AUTH_GROUP_PATH}/me`, 401],
    ['post', `${AUTH_GROUP_PATH}/logout`, 204],
    ['get', `${ADMIN_GROUP_PATH}/anything`, 401],
  ] as const)('%s %s answers %i, never stored and not indexed', async (method, path, status) => {
    const response = await request(buildRealApp())[method](path).set('Origin', SITE).send({});

    expect(response.status).toBe(status);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['x-robots-tag']).toBe('noindex');
  });
});
