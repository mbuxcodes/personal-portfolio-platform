import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createSessionGuard } from '#middleware/session-guard';
import { createAuthService } from '#modules/auth/auth.service';
import { createContentChangeTracker } from '#modules/settings/settings.change-tracking.service';
import { settingRepository } from '#modules/settings/settings.repository';
import { SkillModel } from '#modules/skills/skills.model';
import { skillRepository, type NewSkill } from '#modules/skills/skills.repository';
import { createSkillService } from '#modules/skills/skills.service';
import { SYSTEM_USER_ID } from '#modules/users/users.model';
import { userRepository } from '#modules/users/users.repository';
import { createUserService } from '#modules/users/users.service';
import { createAuditLog } from '#utils/audit-log';
import { validatorOf } from '#utils/public-caching';
import { issueAccessCredential, type SessionCredentialSettings } from '#utils/session-credentials';
import { createApp } from './app.js';
import { registerAllRoutes } from './register-routes.js';
import { ADMIN_GROUP_PATH, API_BASE_PATH } from './route-groups.js';
import { useTestDatabase } from '../test/database-harness.js';
import { createMemoryLogger } from '../test/memory-logger.js';
import { createTestPipelineConfig } from '../test/pipeline-config.js';
import { unusedSettingService } from '../test/unused-setting-service.js';

/**
 * M7.2: the contract tests of PUB-SKL-01 and ADM-SKL-01 to ADM-SKL-05 through the real
 * application, with the real session guard, services, tracker, and a real database engine.
 */
useTestDatabase();

const PUBLIC_PATH = `${API_BASE_PATH}/skills`;
const ADMIN_PATH = `${ADMIN_GROUP_PATH}/skills`;
const SITE = createTestPipelineConfig().siteUrl;
const UNKNOWN_ID = '0123456789abcdef01234567';
const TRACKED_AT = new Date('2026-12-31T10:00:00.000Z');

const SESSION: SessionCredentialSettings = {
  accessTokenSecret: 'test-access-secret-0123456789abcdef',
  refreshTokenSecret: 'test-refresh-secret-fedcba9876543210',
  accessTokenTtlSeconds: 15 * 60,
  inactivityLimitSeconds: 2 * 60 * 60,
  maxLifetimeSeconds: 24 * 60 * 60,
};

const REQUEST_ID = expect.stringMatching(/^req_[0-9a-f]+$/);
const ISO_TIME = expect.stringMatching(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/);

const errorBody = (code: string, details?: { field: string; code: string }[]) => ({
  error: {
    code,
    message: expect.any(String),
    requestId: REQUEST_ID,
    ...(details === undefined
      ? {}
      : { details: details.map((detail) => ({ ...detail, message: expect.any(String) })) }),
  },
});

let cookie: string[] = [];
beforeAll(async () => {
  const issued = await issueAccessCredential(
    { adminId: SYSTEM_USER_ID.toHexString(), now: new Date() },
    SESSION,
  );
  cookie = [`access_credential=${issued.value}`];
});

interface BuildOptions {
  trackerStore?: Parameters<typeof createContentChangeTracker>[0]['store'];
}

async function buildApp({ trackerStore = settingRepository }: BuildOptions = {}) {
  await userRepository.create({
    email: 'owner@portfolio.test',
    passwordHash: 'a-stored-hash-that-no-test-checks',
    sessionsValidFrom: new Date('2026-01-01T00:00:00.000Z'),
  });
  await settingRepository.create({ ownerName: 'Alex', headline: 'Engineer' });

  const memory = createMemoryLogger();
  const userService = createUserService({ auditLog: createAuditLog(memory.logger) });
  const authService = createAuthService({ userService, session: SESSION });
  const tracker = createContentChangeTracker({
    store: trackerStore,
    logger: memory.logger,
    now: () => TRACKED_AT,
  });
  const app = createApp({
    logger: memory.logger,
    trustProxyHops: 0,
    pipeline: createTestPipelineConfig(),
    sessionGuard: createSessionGuard({ authService, logger: memory.logger }),
    registerRoutes: (groups, protections) =>
      registerAllRoutes(groups, protections, {
        authService,
        settingService: unusedSettingService,
        skillService: createSkillService(skillRepository, tracker),
        logger: memory.logger,
      }),
  });
  return { app, ...memory };
}

type Write = 'post' | 'patch' | 'delete';

const send = (app: Express, method: Write, path: string, body?: object) => {
  const pending = request(app)[method](path).set('Cookie', cookie).set('Origin', SITE);
  return body === undefined ? pending : pending.send(body);
};
const read = (app: Express, path: string) => request(app).get(path).set('Cookie', cookie);
const seed = (name: string, category: string, level?: NewSkill['level']) =>
  skillRepository.create({ name, category, level });
const trackedAreas = async () =>
  (await settingRepository.read())?.contentAreaChanges.map((entry) => entry.area) ?? [];

describe('PUB-SKL-01: GET /skills', () => {
  it('returns the contract example: grouped, alphabetical, counting skills', async () => {
    const { app } = await buildApp();
    await seed('Git', 'Tools');
    await seed('TypeScript', 'Languages', 'advanced');
    await seed('JavaScript', 'Languages', 'expert');

    const response = await request(app).get(PUBLIC_PATH).expect(200);

    expect(response.body).toEqual({
      data: [
        {
          category: 'Languages',
          skills: [
            { name: 'JavaScript', level: 'expert' },
            { name: 'TypeScript', level: 'advanced' },
          ],
        },
        { category: 'Tools', skills: [{ name: 'Git', level: null }] },
      ],
      meta: { totalItems: 3 },
    });
  });

  it('returns an empty list when there are no skills', async () => {
    const { app } = await buildApp();

    const response = await request(app).get(PUBLIC_PATH).expect(200);

    expect(response.body).toEqual({ data: [], meta: { totalItems: 0 } });
  });

  it('is revalidated: a validator, 304 when unchanged, 200 after a change', async () => {
    const { app } = await buildApp();
    await seed('Git', 'Tools');

    const first = await request(app).get(PUBLIC_PATH).expect(200);
    const etag = first.headers['etag'] ?? '';
    expect(first.headers['cache-control']).toBe('no-cache');
    expect(etag).toBe(validatorOf(first.body));
    await request(app).get(PUBLIC_PATH).set('If-None-Match', etag).expect(304);

    await send(app, 'post', ADMIN_PATH, { name: 'Docker', category: 'Tools' }).expect(201);
    await request(app).get(PUBLIC_PATH).set('If-None-Match', etag).expect(200);
  });

  it('refuses a query parameter', async () => {
    const { app } = await buildApp();

    const response = await request(app).get(`${PUBLIC_PATH}?category=Tools`).expect(422);

    expect(response.body.error.code).toBe('INVALID_QUERY_PARAMETER');
  });
});

describe('ADM-SKL-01: GET /admin/skills', () => {
  it('returns a flat list by category then name, never stored', async () => {
    const { app } = await buildApp();
    await seed('Git', 'Tools');
    await seed('TypeScript', 'Languages', 'advanced');

    const response = await read(app, ADMIN_PATH).expect(200);

    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.meta).toEqual({ totalItems: 2 });
    expect(response.body.data).toEqual(
      [
        { name: 'TypeScript', category: 'Languages', level: 'advanced' },
        { name: 'Git', category: 'Tools', level: null },
      ].map((skill) => ({
        id: expect.any(String),
        ...skill,
        createdAt: ISO_TIME,
        updatedAt: ISO_TIME,
      })),
    );
  });
});

describe('ADM-SKL-02: POST /admin/skills', () => {
  it('creates a trimmed skill, answers 201, and records the area', async () => {
    const { app } = await buildApp();

    const response = await send(app, 'post', ADMIN_PATH, {
      name: '  TypeScript ',
      category: ' Languages ',
      level: 'advanced',
    }).expect(201);

    expect(response.body).toEqual({
      data: {
        id: expect.stringMatching(/^[0-9a-f]{24}$/),
        name: 'TypeScript',
        category: 'Languages',
        level: 'advanced',
        createdAt: ISO_TIME,
        updatedAt: ISO_TIME,
      },
    });
    expect(await trackedAreas()).toEqual(['skills']);
  });

  it('reuses the spelling of an existing category', async () => {
    const { app } = await buildApp();
    await seed('React', 'Frontend');

    const response = await send(app, 'post', ADMIN_PATH, {
      name: 'Vue',
      category: 'frontend',
    }).expect(201);

    expect(response.body.data.category).toBe('Frontend');
  });

  it.each(['react', 'REACT'])('answers 409 DUPLICATE_SKILL for %s', async (name) => {
    const { app } = await buildApp();
    await seed('React', 'Frontend');

    const response = await send(app, 'post', ADMIN_PATH, { name, category: 'Frontend' }).expect(
      409,
    );

    expect(response.body).toEqual(
      errorBody('DUPLICATE_SKILL', [{ field: 'name', code: 'DUPLICATE' }]),
    );
    expect(await trackedAreas()).toEqual([]);
  });

  it('lets one of many simultaneous duplicates through', async () => {
    const { app } = await buildApp();

    const responses = await Promise.all(
      ['React', 'react', 'REACT', 'ReAct', 'reacT'].map((name) =>
        send(app, 'post', ADMIN_PATH, { name, category: 'Frontend' }),
      ),
    );

    expect(responses.map(({ status }) => status).sort()).toEqual([201, 409, 409, 409, 409]);
    expect(await SkillModel.countDocuments()).toBe(1);
  });

  it.each([
    [
      {},
      [
        ['name', 'REQUIRED'],
        ['category', 'REQUIRED'],
      ],
    ],
    [
      { name: '  ', category: null },
      [
        ['name', 'REQUIRED'],
        ['category', 'REQUIRED'],
      ],
    ],
    [
      { name: 'x'.repeat(101), category: 'x'.repeat(51) },
      [
        ['name', 'TOO_LONG'],
        ['category', 'TOO_LONG'],
      ],
    ],
    [{ name: 'A', category: 'B', level: 'guru' }, [['level', 'NOT_ALLOWED_VALUE']]],
    [{ name: 'A', category: 'B', level: 'Expert' }, [['level', 'NOT_ALLOWED_VALUE']]],
    [{ name: 'A', category: 'B', order: 1 }, [['order', 'UNKNOWN_FIELD']]],
    [{ name: 'A', category: 'B', id: UNKNOWN_ID }, [['id', 'READ_ONLY']]],
  ])('rejects %j and stores nothing', async (body, expected) => {
    const { app } = await buildApp();

    const response = await send(app, 'post', ADMIN_PATH, body).expect(422);

    expect(response.body).toEqual(
      errorBody(
        'VALIDATION_FAILED',
        expected.map(([field, code]) => ({ field: field!, code: code! })),
      ),
    );
    expect(await SkillModel.countDocuments()).toBe(0);
    expect(await trackedAreas()).toEqual([]);
  });

  it('accepts values at their limits and a null level', async () => {
    const { app } = await buildApp();

    await send(app, 'post', ADMIN_PATH, {
      name: 'x'.repeat(100),
      category: 'y'.repeat(50),
      level: null,
    }).expect(201);
  });

  it('succeeds and logs when change tracking fails (ADR-24)', async () => {
    const { app, entries } = await buildApp({
      trackerStore: { recordAreaChange: () => Promise.reject(new Error('down')) },
    });

    await send(app, 'post', ADMIN_PATH, { name: 'Git', category: 'Tools' }).expect(201);

    expect(await SkillModel.countDocuments()).toBe(1);
    expect(entries).toContainEqual(
      expect.objectContaining({ event: 'content_change_tracking_failed', area: 'skills' }),
    );
  });
});

describe('ADM-SKL-03: GET /admin/skills/{id}', () => {
  it('returns one skill', async () => {
    const { app } = await buildApp();
    const skill = await seed('Git', 'Tools');

    const response = await read(app, `${ADMIN_PATH}/${skill._id.toString()}`).expect(200);

    expect(response.body.data).toMatchObject({ id: skill._id.toString(), name: 'Git' });
  });

  it.each([UNKNOWN_ID, 'not-an-id'])('answers 404 NOT_FOUND for %s', async (id) => {
    const { app } = await buildApp();

    const response = await read(app, `${ADMIN_PATH}/${id}`).expect(404);

    expect(response.body).toEqual(errorBody('NOT_FOUND'));
  });
});

describe('ADM-SKL-04: PATCH /admin/skills/{id}', () => {
  it('changes only the given fields, clears the level with null, and records the area', async () => {
    const { app } = await buildApp();
    const skill = await seed('Git', 'Tools', 'expert');
    const path = `${ADMIN_PATH}/${skill._id.toString()}`;

    const moved = await send(app, 'patch', path, { category: 'Version control' }).expect(200);
    expect(moved.body.data).toMatchObject({
      name: 'Git',
      category: 'Version control',
      level: 'expert',
    });

    const cleared = await send(app, 'patch', path, { level: null }).expect(200);
    expect(cleared.body.data.level).toBeNull();
    expect(await trackedAreas()).toEqual(['skills']);
  });

  it.each([[{ name: 'react' }], [{ name: 'REACT', category: 'frontend' }]])(
    'answers 409 for %j and changes nothing',
    async (body) => {
      const { app } = await buildApp();
      await seed('React', 'Frontend');
      const vue = await seed('Vue', 'Frontend');

      const response = await send(app, 'patch', `${ADMIN_PATH}/${vue._id.toString()}`, body).expect(
        409,
      );

      expect(response.body.error.code).toBe('DUPLICATE_SKILL');
      expect((await skillRepository.findById(vue._id.toString()))?.name).toBe('Vue');
      expect(await trackedAreas()).toEqual([]);
    },
  );

  it('answers 409 when a move would make a duplicate', async () => {
    const { app } = await buildApp();
    await seed('React', 'Frontend');
    const other = await seed('React', 'Backend');

    await send(app, 'patch', `${ADMIN_PATH}/${other._id.toString()}`, {
      category: 'Frontend',
    }).expect(409);
  });

  it('lets one of two simultaneous renames to the same name through', async () => {
    const { app } = await buildApp();
    const skills = [await seed('A', 'Tools'), await seed('B', 'Tools')];

    const responses = await Promise.all(
      skills.map((skill) =>
        send(app, 'patch', `${ADMIN_PATH}/${skill._id.toString()}`, { name: 'Same' }),
      ),
    );

    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
  });

  it.each([
    [{ name: '' }, 'name', 'REQUIRED'],
    [{ category: null }, 'category', 'REQUIRED'],
    [{ level: 'guru' }, 'level', 'NOT_ALLOWED_VALUE'],
    [{ createdAt: '2026-01-01' }, 'createdAt', 'READ_ONLY'],
  ])('rejects %j', async (body, field, code) => {
    const { app } = await buildApp();
    const skill = await seed('Git', 'Tools');

    const response = await send(app, 'patch', `${ADMIN_PATH}/${skill._id.toString()}`, body).expect(
      422,
    );

    expect(response.body).toEqual(errorBody('VALIDATION_FAILED', [{ field, code }]));
  });

  it('answers 404 for an unknown skill', async () => {
    const { app } = await buildApp();

    await send(app, 'patch', `${ADMIN_PATH}/${UNKNOWN_ID}`, { name: 'X' }).expect(404);
  });
});

describe('ADM-SKL-05: DELETE /admin/skills/{id}', () => {
  it('removes the skill, answers 204, records the area, and drops an empty category', async () => {
    const { app } = await buildApp();
    const skill = await seed('Git', 'Tools');

    const response = await send(app, 'delete', `${ADMIN_PATH}/${skill._id.toString()}`).expect(204);

    expect(response.text).toBe('');
    expect(await trackedAreas()).toEqual(['skills']);
    expect((await request(app).get(PUBLIC_PATH)).body.data).toEqual([]);
  });

  it('answers 404 for an unknown skill and records nothing', async () => {
    const { app } = await buildApp();

    await send(app, 'delete', `${ADMIN_PATH}/${UNKNOWN_ID}`).expect(404);

    expect(await trackedAreas()).toEqual([]);
  });
});

describe('the admin endpoints are protected', () => {
  it.each([
    ['get', ''],
    ['post', ''],
    ['get', `/${UNKNOWN_ID}`],
    ['patch', `/${UNKNOWN_ID}`],
    ['delete', `/${UNKNOWN_ID}`],
  ] as const)('%s /admin/skills%s needs a session', async (method, suffix) => {
    const { app } = await buildApp();

    const response = await request(app)[method](`${ADMIN_PATH}${suffix}`).set('Origin', SITE);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('refuses a cross-site write and stores nothing (TD-030)', async () => {
    const { app } = await buildApp();

    await request(app)
      .post(ADMIN_PATH)
      .set('Cookie', cookie)
      .set('Origin', 'https://evil.example')
      .send({ name: 'Git', category: 'Tools' })
      .expect(403);

    expect(await SkillModel.countDocuments()).toBe(0);
  });
});
