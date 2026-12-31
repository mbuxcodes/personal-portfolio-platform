import { readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createSessionGuard } from '#middleware/session-guard';
import { createAuthService } from '#modules/auth/auth.service';
import { SETTING_ID, SettingModel } from '#modules/settings/settings.model';
import { settingRepository, type NewSetting } from '#modules/settings/settings.repository';
import { createContentChangeTracker } from '#modules/settings/settings.change-tracking.service';
import { createSettingService, type SettingService } from '#modules/settings/settings.service';
import { SYSTEM_USER_ID } from '#modules/users/users.model';
import { userRepository } from '#modules/users/users.repository';
import { createUserService } from '#modules/users/users.service';
import { ServiceUnavailableError } from '#utils/application-error';
import { createAuditLog } from '#utils/audit-log';
import { PUBLIC_CACHE_CONTROL, validatorOf } from '#utils/public-caching';
import { issueAccessCredential, type SessionCredentialSettings } from '#utils/session-credentials';
import { createApp } from './app.js';
import { registerAllRoutes } from './register-routes.js';
import { ADMIN_GROUP_PATH, API_BASE_PATH } from './route-groups.js';
import { useTestDatabase } from '../test/database-harness.js';
import { createMemoryLogger } from '../test/memory-logger.js';
import { requestWith } from '../test/write-request.js';
import { createTestPipelineConfig } from '../test/pipeline-config.js';
import { unusedSkillService } from '../test/unused-skill-service.js';

/**
 * M7.1: the contract tests of PUB-SET-01, ADM-SET-01, and ADM-SET-02, and of the change tracker's
 * place in them, through the real application: the real pipeline, the real session guard, the real
 * routes, the real services and mappers, and a real database engine. Credentials are issued by the
 * M5.1 module for the one Admin, as the sign-in does.
 */
useTestDatabase();

const PUBLIC_PATH = `${API_BASE_PATH}/settings`;
const ADMIN_PATH = `${ADMIN_GROUP_PATH}/settings`;
const SITE = createTestPipelineConfig().siteUrl;
const ADMIN_ID = SYSTEM_USER_ID.toHexString();
const TRACKED_AT = new Date('2026-12-15T10:00:00.000Z');

const SESSION: SessionCredentialSettings = {
  accessTokenSecret: 'test-access-secret-0123456789abcdef',
  refreshTokenSecret: 'test-refresh-secret-fedcba9876543210',
  accessTokenTtlSeconds: 15 * 60,
  inactivityLimitSeconds: 2 * 60 * 60,
  maxLifetimeSeconds: 24 * 60 * 60,
};

const REQUEST_ID = expect.stringMatching(/^req_[0-9a-f]+$/);
const UNAUTHENTICATED = {
  error: { code: 'UNAUTHENTICATED', message: 'Please sign in to continue.', requestId: REQUEST_ID },
};
const FORBIDDEN = {
  error: {
    code: 'FORBIDDEN',
    message: 'This request could not be completed.',
    requestId: REQUEST_ID,
  },
};
const validationFailed = (details: { field: string; code: string }[]) => ({
  error: {
    code: 'VALIDATION_FAILED',
    message: 'Please correct the highlighted fields.',
    details: details.map((detail) => ({ ...detail, message: expect.any(String) })),
    requestId: REQUEST_ID,
  },
});

const PUBLIC_FIELDS = [
  'ownerName',
  'headline',
  'homeIntroduction',
  'aboutNarrative',
  'professionalBackground',
  'profileImage',
  'availabilityStatement',
  'professionalLinks',
  'publicContactDetails',
  'siteTitle',
  'siteDescription',
  'defaultShareImage',
].sort();
const ADMIN_FIELDS = [...PUBLIC_FIELDS, 'id', 'createdAt', 'updatedAt'].sort();

/** Names that must never appear in any Settings response, as a key or as text. */
const PRIVATE_TEXT = ['contentAreaChanges', 'lastChangedAt', '__v', '_id', 'sessionsValidFrom'];

let accessCredential = '';
beforeAll(async () => {
  accessCredential = (await issueAccessCredential({ adminId: ADMIN_ID, now: new Date() }, SESSION))
    .value;
});

interface AppOptions {
  /** What the change tracker writes to. A failing one proves that tracking is best effort. */
  trackerStore?: Parameters<typeof createContentChangeTracker>[0]['store'];
  /** Replaces the whole Settings service, for a test of how the endpoints report a service failure. */
  settingService?: Pick<SettingService, 'readPublic' | 'readForAdmin' | 'update'>;
}

function buildApp({ trackerStore = settingRepository, settingService }: AppOptions = {}) {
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
    // 100 kB, so a text at the 20,000-character limit fits in a request.
    pipeline: createTestPipelineConfig({
      bodyLimits: { jsonBytes: 100_000, multipartBytes: 2048 },
    }),
    sessionGuard: createSessionGuard({ authService, logger: memory.logger }),
    registerRoutes: (groups, protections) =>
      registerAllRoutes(groups, protections, {
        authService,
        settingService: settingService ?? createSettingService(settingRepository, tracker),
        skillService: unusedSkillService,
        logger: memory.logger,
      }),
  });
  return { app, ...memory };
}

const seedAdmin = () =>
  userRepository.create({
    email: 'owner@portfolio.test',
    passwordHash: 'a-stored-hash-that-no-test-checks',
    sessionsValidFrom: new Date('2026-01-01T00:00:00.000Z'),
  });

const seedSetting = (extra: Partial<NewSetting> = {}) =>
  settingRepository.create({ ownerName: 'Alex Morgan', headline: 'Full Stack Engineer', ...extra });

const storedAreas = async () => (await settingRepository.read())?.contentAreaChanges ?? [];
const storedSetting = async () => {
  const stored = await settingRepository.read();
  if (stored === null) throw new Error('No Setting is stored');
  return stored;
};

const cookie = (value = accessCredential) => [`access_credential=${value}`];

const readPublic = (app: Express) => request(app).get(PUBLIC_PATH);
const readAsAdmin = (app: Express) => request(app).get(ADMIN_PATH).set('Cookie', cookie());
const patchAsAdmin = (app: Express, body: unknown, origin: string | null = SITE) => {
  const pending = request(app).patch(ADMIN_PATH).set('Cookie', cookie());
  return (origin === null ? pending : pending.set('Origin', origin)).send(body as object);
};

/** A Setting with every public field filled, and the private change list filled for every area. */
async function seedFullSetting() {
  await seedAdmin();
  await seedSetting({
    homeIntroduction: 'I build reliable web applications.',
    aboutNarrative: 'A software engineer with a focus on maintainable systems.',
    professionalBackground: 'Five years of production work.',
    availabilityStatement: 'Open to full-time roles from January.',
    professionalLinks: [{ label: 'GitHub', address: 'https://github.com/example' }],
    publicContactDetails: [{ label: 'Email', value: 'alex@example.com' }],
    siteTitle: 'Alex Morgan, Full Stack Engineer',
    siteDescription: 'Portfolio, projects, and writing by Alex Morgan.',
  });
}

describe('PUB-SET-01: GET /settings', () => {
  it('returns the public portfolio information to a visitor with no session', async () => {
    await seedFullSetting();
    const { app } = buildApp();

    const response = await readPublic(app).expect(200);

    expect(response.headers['content-type']).toMatch(/application\/json/);
    expect(response.body).toEqual({
      data: {
        ownerName: 'Alex Morgan',
        headline: 'Full Stack Engineer',
        homeIntroduction: 'I build reliable web applications.',
        aboutNarrative: 'A software engineer with a focus on maintainable systems.',
        professionalBackground: 'Five years of production work.',
        profileImage: null,
        availabilityStatement: 'Open to full-time roles from January.',
        professionalLinks: [{ label: 'GitHub', address: 'https://github.com/example' }],
        publicContactDetails: [{ label: 'Email', value: 'alex@example.com' }],
        siteTitle: 'Alex Morgan, Full Stack Engineer',
        siteDescription: 'Portfolio, projects, and writing by Alex Morgan.',
        defaultShareImage: null,
      },
    });
  });

  it('needs no credential and sets no cookie', async () => {
    await seedFullSetting();
    const { app } = buildApp();

    const response = await readPublic(app).expect(200);

    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('shows empty optional fields as null and empty lists as empty lists', async () => {
    await seedSetting();
    const { app } = buildApp();

    const response = await readPublic(app).expect(200);

    expect(response.body.data).toEqual({
      ownerName: 'Alex Morgan',
      headline: 'Full Stack Engineer',
      homeIntroduction: null,
      aboutNarrative: null,
      professionalBackground: null,
      profileImage: null,
      availabilityStatement: null,
      professionalLinks: [],
      publicContactDetails: [],
      siteTitle: null,
      siteDescription: null,
      defaultShareImage: null,
    });
  });

  describe('private field canary', () => {
    /**
     * Every private and internal field of the stored Setting gets a value that cannot be mistaken
     * for anything else: the private change list for all seven areas, and fields that no schema
     * knows, written straight into the collection so that the model cannot stop them. If any of
     * them reached the response, the key or the value would show.
     */
    async function seedCanaries() {
      await seedFullSetting();
      const tracker = createContentChangeTracker({
        store: settingRepository,
        logger: createMemoryLogger().logger,
        now: () => new Date('2031-03-04T05:06:07.890Z'),
      });
      for (const area of [
        'projects',
        'skills',
        'experience',
        'education',
        'certifications',
        'blog',
        'settings',
      ] as const) {
        await tracker.recordChange(area);
      }
      await SettingModel.collection.updateOne(
        { _id: SETTING_ID },
        {
          $set: {
            internalNotes: 'CANARY-internalNotes',
            adminOnlyField: 'CANARY-adminOnlyField',
            passwordHash: 'CANARY-passwordHash',
            secretToken: 'CANARY-secretToken',
            nested: { deep: 'CANARY-nested' },
          },
        },
      );
      const stored = await SettingModel.collection.findOne({ _id: SETTING_ID });
      return {
        createdAt: (stored?.createdAt as Date).toISOString(),
        updatedAt: (stored?.updatedAt as Date).toISOString(),
      };
    }

    it('returns exactly the public fields and no private or internal one', async () => {
      const times = await seedCanaries();
      const { app } = buildApp();

      const response = await readPublic(app).expect(200);
      const text = response.text;

      expect(Object.keys(response.body.data).sort()).toEqual(PUBLIC_FIELDS);
      expect(Object.keys(response.body)).toEqual(['data']);
      expect(text).not.toContain('CANARY');
      for (const name of PRIVATE_TEXT) expect(text, `"${name}" leaked`).not.toContain(name);
      expect(text).not.toContain('2031-03-04');
      expect(text).not.toContain(SETTING_ID.toHexString());
      expect(text).not.toContain(times.createdAt);
      expect(text).not.toContain(times.updatedAt);
    });

    it('shows no key named like a system field', async () => {
      await seedCanaries();
      const { app } = buildApp();

      const { data } = (await readPublic(app).expect(200)).body as {
        data: Record<string, unknown>;
      };

      for (const key of ['id', '_id', 'createdAt', 'updatedAt', 'contentAreaChanges', '__v']) {
        expect(data).not.toHaveProperty(key);
      }
    });

    it('still shows nothing private after the Setting is changed through the API', async () => {
      await seedCanaries();
      const { app } = buildApp();

      await patchAsAdmin(app, { headline: 'Changed headline' }).expect(200);
      const response = await readPublic(app).expect(200);

      expect(Object.keys(response.body.data).sort()).toEqual(PUBLIC_FIELDS);
      expect(response.text).not.toContain('CANARY');
      expect(response.text).not.toContain('contentAreaChanges');
      expect(response.text).not.toContain('lastChangedAt');
    });
  });

  describe('caching (TD-037) and the availability check (TD-042)', () => {
    it('may be kept but must be revalidated before every reuse, and carries a validator', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await readPublic(app).expect(200);

      expect(response.headers['cache-control']).toBe('no-cache');
      expect(response.headers['etag']).toBe(validatorOf({ data: response.body.data }));
      expect(response.headers['etag']).toMatch(/^W\/"/);
    });

    it('is marked no-index like every API response', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await readPublic(app).expect(200);

      expect(response.headers['x-robots-tag']).toBe('noindex');
    });

    it('answers 304 with no body when the visitor holds the current version', async () => {
      await seedFullSetting();
      const { app } = buildApp();
      const first = await readPublic(app).expect(200);

      const second = await readPublic(app)
        .set('If-None-Match', first.headers['etag'] ?? '')
        .expect(304);

      expect(second.text).toBe('');
      expect(second.headers['etag']).toBe(first.headers['etag']);
      expect(second.headers['cache-control']).toBe('no-cache');
    });

    it('answers 200 with the new content and a new validator once the Setting has changed (BR-006)', async () => {
      await seedFullSetting();
      const { app } = buildApp();
      const first = await readPublic(app).expect(200);

      await patchAsAdmin(app, { headline: 'A new headline' }).expect(200);
      const second = await readPublic(app)
        .set('If-None-Match', first.headers['etag'] ?? '')
        .expect(200);

      expect(second.body.data.headline).toBe('A new headline');
      expect(second.headers['etag']).not.toBe(first.headers['etag']);
    });

    it('reads the database even when it answers 304, so the availability check tests it', async () => {
      await seedFullSetting();
      const { app } = buildApp();
      const first = await readPublic(app).expect(200);
      await SettingModel.collection.deleteMany({});

      // The visitor holds a current version, but the Setting is gone: that must not look healthy.
      const response = await readPublic(app)
        .set('If-None-Match', first.headers['etag'] ?? '')
        .expect(500);

      expect(response.body.error.code).toBe('INTERNAL_ERROR');
    });

    it('answers a HEAD request, as an availability monitor may send one', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await request(app).head(PUBLIC_PATH).expect(200);

      expect(response.text).toBeUndefined();
      expect(response.headers['etag']).toMatch(/^W\//);
    });

    it('fails the availability check when the Setting does not exist: 500 INTERNAL_ERROR, logged', async () => {
      const { app, entries } = buildApp();

      const response = await readPublic(app).expect(500);

      expect(response.body).toEqual({
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Something went wrong on our side. Please try again.',
          requestId: REQUEST_ID,
        },
      });
      expect(response.text).not.toContain('Setting record');
      expect(entries.some((entry) => entry.level === 'error')).toBe(true);
    });

    it('fails the availability check when the database cannot be reached: 503, with no private detail', async () => {
      const { app } = buildApp({
        settingService: {
          readPublic: () => Promise.reject(new ServiceUnavailableError()),
          readForAdmin: () => Promise.reject(new ServiceUnavailableError()),
          update: () => Promise.reject(new ServiceUnavailableError()),
        },
      });

      const response = await readPublic(app).expect(503);

      expect(response.body.error.code).toBe('SERVICE_UNAVAILABLE');
      expect(response.headers['cache-control']).not.toBe(PUBLIC_CACHE_CONTROL);
    });
  });
});

describe('ADM-SET-01: GET /admin/settings', () => {
  it('rejects a request with no session: 401 UNAUTHENTICATED', async () => {
    await seedFullSetting();
    const { app } = buildApp();

    const response = await request(app).get(ADMIN_PATH).expect(401);

    expect(response.body).toEqual(UNAUTHENTICATED);
    expect(response.text).not.toContain('Alex Morgan');
  });

  it('rejects a credential that is not authentic', async () => {
    await seedFullSetting();
    const { app } = buildApp();

    const response = await request(app)
      .get(ADMIN_PATH)
      .set('Cookie', cookie('not.a.credential'))
      .expect(401);

    expect(response.body.error.code).toBe('UNAUTHENTICATED');
    expect(response.text).not.toContain('Alex Morgan');
  });

  it('rejects a credential of a session that has ended', async () => {
    await seedFullSetting();
    const { app } = buildApp();
    const old = await issueAccessCredential(
      { adminId: ADMIN_ID, now: new Date(Date.now() - 3 * 60 * 60 * 1000) },
      SESSION,
    );

    const response = await request(app)
      .get(ADMIN_PATH)
      .set('Cookie', cookie(old.value))
      .expect(401);

    expect(response.body.error.code).toBe('SESSION_EXPIRED');
  });

  it('returns the settings to the signed-in Admin in the admin view', async () => {
    await seedFullSetting();
    const { app } = buildApp();

    const response = await readAsAdmin(app).expect(200);

    expect(Object.keys(response.body)).toEqual(['data']);
    expect(Object.keys(response.body.data).sort()).toEqual(ADMIN_FIELDS);
    expect(response.body.data).toMatchObject({
      id: SETTING_ID.toHexString(),
      ownerName: 'Alex Morgan',
      headline: 'Full Stack Engineer',
      homeIntroduction: 'I build reliable web applications.',
      professionalLinks: [{ label: 'GitHub', address: 'https://github.com/example' }],
      publicContactDetails: [{ label: 'Email', value: 'alex@example.com' }],
      profileImage: null,
      defaultShareImage: null,
    });
    expect(response.body.data.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/);
    expect(response.body.data.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/);
  });

  it('is never stored by a browser or a proxy', async () => {
    await seedFullSetting();
    const { app } = buildApp();

    const response = await readAsAdmin(app).expect(200);

    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('never returns the private change list, even after changes have been recorded', async () => {
    await seedFullSetting();
    const { app } = buildApp();
    await patchAsAdmin(app, { headline: 'Changed' }).expect(200);
    expect(await storedAreas()).toHaveLength(1);

    const response = await readAsAdmin(app).expect(200);

    for (const name of PRIVATE_TEXT) expect(response.text, `"${name}" leaked`).not.toContain(name);
    expect(response.text).not.toContain(TRACKED_AT.toISOString());
    expect(Object.keys(response.body.data).sort()).toEqual(ADMIN_FIELDS);
  });

  it('does not return fields that exist in the database but not in the contract', async () => {
    await seedFullSetting();
    await SettingModel.collection.updateOne(
      { _id: SETTING_ID },
      { $set: { internalNotes: 'CANARY-internalNotes', secretToken: 'CANARY-secretToken' } },
    );
    const { app } = buildApp();

    const response = await readAsAdmin(app).expect(200);

    expect(response.text).not.toContain('CANARY');
    expect(Object.keys(response.body.data).sort()).toEqual(ADMIN_FIELDS);
  });

  it('answers 500 INTERNAL_ERROR, and not 404, when the Setting does not exist', async () => {
    await seedAdmin();
    const { app } = buildApp();

    const response = await readAsAdmin(app).expect(500);

    expect(response.body.error.code).toBe('INTERNAL_ERROR');
  });

  it('has no create and no delete: only reading and changing are allowed', async () => {
    await seedFullSetting();
    const { app } = buildApp();

    for (const method of ['post', 'put', 'delete'] as const) {
      const response = await requestWith(app, method, ADMIN_PATH)
        .set('Cookie', cookie())
        .set('Origin', SITE);
      expect(response.status, method).toBe(405);
      expect(response.body.error.code).toBe('METHOD_NOT_ALLOWED');
      expect(response.headers['allow']).toBe('GET, HEAD, PATCH');
    }
    expect(await storedSetting()).toMatchObject({ ownerName: 'Alex Morgan' });
  });
});

describe('ADM-SET-02: PATCH /admin/settings', () => {
  describe('who may change the settings', () => {
    it('rejects a request with no session, and changes nothing', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await request(app)
        .patch(ADMIN_PATH)
        .set('Origin', SITE)
        .send({ headline: 'Changed' })
        .expect(401);

      expect(response.body).toEqual(UNAUTHENTICATED);
      expect((await storedSetting()).headline).toBe('Full Stack Engineer');
      expect(await storedAreas()).toEqual([]);
    });

    it('rejects a cross-site request from a signed-in Admin, and changes nothing (TD-030)', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const wrongOrigin = await patchAsAdmin(
        app,
        { headline: 'Changed' },
        'https://evil.example',
      ).expect(403);
      const noOrigin = await patchAsAdmin(app, { headline: 'Changed' }, null).expect(403);

      expect(wrongOrigin.body).toEqual(FORBIDDEN);
      expect(noOrigin.body).toEqual(FORBIDDEN);
      expect((await storedSetting()).headline).toBe('Full Stack Engineer');
      expect(await storedAreas()).toEqual([]);
    });

    it('is never stored by a browser or a proxy, whatever the answer', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const refused = await request(app).patch(ADMIN_PATH).send({}).expect(401);
      const rejected = await patchAsAdmin(app, { unknownField: 'test' }).expect(422);
      const accepted = await patchAsAdmin(app, { headline: 'Changed' }).expect(200);

      for (const response of [refused, rejected, accepted]) {
        expect(response.headers['cache-control']).toBe('no-store');
      }
    });
  });

  describe('text fields', () => {
    it('changes the provided text fields and answers 200 with the Setting in the admin view', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await patchAsAdmin(app, {
        ownerName: 'Sam Rivera',
        headline: 'Platform Engineer',
        homeIntroduction: 'A new home introduction.',
        siteTitle: 'Sam Rivera',
      }).expect(200);

      expect(Object.keys(response.body.data).sort()).toEqual(ADMIN_FIELDS);
      expect(response.body.data).toMatchObject({
        id: SETTING_ID.toHexString(),
        ownerName: 'Sam Rivera',
        headline: 'Platform Engineer',
        homeIntroduction: 'A new home introduction.',
        siteTitle: 'Sam Rivera',
        // Omitted fields do not change.
        aboutNarrative: 'A software engineer with a focus on maintainable systems.',
        professionalLinks: [{ label: 'GitHub', address: 'https://github.com/example' }],
      });
      expect(await storedSetting()).toMatchObject({
        ownerName: 'Sam Rivera',
        headline: 'Platform Engineer',
        homeIntroduction: 'A new home introduction.',
        aboutNarrative: 'A software engineer with a focus on maintainable systems.',
      });
    });

    it('trims text before it is stored (DV-019)', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await patchAsAdmin(app, { ownerName: '  Sam Rivera  ' }).expect(200);

      expect(response.body.data.ownerName).toBe('Sam Rivera');
      expect((await storedSetting()).ownerName).toBe('Sam Rivera');
    });

    it('moves updatedAt forward and keeps createdAt', async () => {
      await seedFullSetting();
      const { app } = buildApp();
      const before = (await readAsAdmin(app).expect(200)).body.data;
      await new Promise((resolve) => setTimeout(resolve, 15));

      const after = (await patchAsAdmin(app, { headline: 'Changed' }).expect(200)).body.data;

      expect(after.createdAt).toBe(before.createdAt);
      expect(new Date(after.updatedAt).getTime()).toBeGreaterThan(
        new Date(before.updatedAt).getTime(),
      );
    });

    it('makes the change visible to visitors on their next load', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      await patchAsAdmin(app, { availabilityStatement: 'Not available until March.' }).expect(200);

      expect((await readPublic(app).expect(200)).body.data.availabilityStatement).toBe(
        'Not available until March.',
      );
    });

    it('answers 200 and changes nothing for an empty body', async () => {
      await seedFullSetting();
      const { app } = buildApp();
      const before = (await readAsAdmin(app).expect(200)).body.data;

      const response = await patchAsAdmin(app, {}).expect(200);

      expect(response.body.data).toEqual(before);
      expect(await storedAreas()).toEqual([]);
    });
  });

  describe('list fields', () => {
    it('replaces a list as a whole', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await patchAsAdmin(app, {
        professionalLinks: [
          { label: 'LinkedIn', address: 'https://www.linkedin.com/in/example' },
          { label: 'Site', address: 'https://alex.example' },
        ],
      }).expect(200);

      expect(response.body.data.professionalLinks).toEqual([
        { label: 'LinkedIn', address: 'https://www.linkedin.com/in/example' },
        { label: 'Site', address: 'https://alex.example' },
      ]);
      expect((await storedSetting()).professionalLinks.map((link) => link.label)).toEqual([
        'LinkedIn',
        'Site',
      ]);
      // The other list was not given, so it did not change.
      expect(response.body.data.publicContactDetails).toEqual([
        { label: 'Email', value: 'alex@example.com' },
      ]);
    });

    it('replaces the contact details as a whole', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await patchAsAdmin(app, {
        publicContactDetails: [
          { label: 'Phone', value: '+92 300 0000000' },
          { label: 'Location', value: 'Karachi' },
        ],
      }).expect(200);

      expect(response.body.data.publicContactDetails).toEqual([
        { label: 'Phone', value: '+92 300 0000000' },
        { label: 'Location', value: 'Karachi' },
      ]);
    });

    it('an empty list replaces the list with nothing', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await patchAsAdmin(app, { professionalLinks: [] }).expect(200);

      expect(response.body.data.professionalLinks).toEqual([]);
    });

    it('null clears a list to an empty list', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await patchAsAdmin(app, {
        professionalLinks: null,
        publicContactDetails: null,
      }).expect(200);

      expect(response.body.data.professionalLinks).toEqual([]);
      expect(response.body.data.publicContactDetails).toEqual([]);
      expect((await readPublic(app).expect(200)).body.data.professionalLinks).toEqual([]);
    });

    it('rejects a list with a blank entry, names the entry, and changes nothing', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await patchAsAdmin(app, {
        professionalLinks: [
          { label: 'GitHub', address: 'https://github.com/example' },
          { label: '', address: 'https://example.com' },
        ],
      }).expect(422);

      expect(response.body).toEqual(
        validationFailed([{ field: 'professionalLinks[1].label', code: 'REQUIRED' }]),
      );
      expect((await storedSetting()).professionalLinks).toEqual([
        { label: 'GitHub', address: 'https://github.com/example' },
      ]);
    });

    it('rejects a contact detail with a blank value', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await patchAsAdmin(app, {
        publicContactDetails: [{ label: 'Email', value: '   ' }],
      }).expect(422);

      expect(response.body).toEqual(
        validationFailed([{ field: 'publicContactDetails[0].value', code: 'REQUIRED' }]),
      );
    });

    it('rejects a link address that is not a complete web address', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await patchAsAdmin(app, {
        professionalLinks: [{ label: 'Site', address: 'alex.example' }],
      }).expect(422);

      expect(response.body).toEqual(
        validationFailed([{ field: 'professionalLinks[0].address', code: 'INVALID_URL' }]),
      );
    });

    it('rejects a blank text where an entry is expected', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await patchAsAdmin(app, { professionalLinks: ['', 'x'] }).expect(422);

      expect(response.body.error.details.map((detail: { field: string }) => detail.field)).toEqual([
        'professionalLinks[0]',
        'professionalLinks[1]',
      ]);
    });
  });

  describe('null clears an optional value', () => {
    it('removes the value, so the Admin and the visitor both see null', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await patchAsAdmin(app, {
        homeIntroduction: null,
        availabilityStatement: null,
        siteDescription: null,
      }).expect(200);

      expect(response.body.data).toMatchObject({
        homeIntroduction: null,
        availabilityStatement: null,
        siteDescription: null,
        // Not given, so not changed.
        aboutNarrative: 'A software engineer with a focus on maintainable systems.',
      });
      const stored = await SettingModel.collection.findOne({ _id: SETTING_ID });
      expect(stored).not.toHaveProperty('homeIntroduction');
      expect((await readPublic(app).expect(200)).body.data.homeIntroduction).toBeNull();
    });

    it('rejects a blank text for an optional field: null is how a value is removed', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await patchAsAdmin(app, { homeIntroduction: '   ' }).expect(422);

      expect(response.body).toEqual(
        validationFailed([{ field: 'homeIntroduction', code: 'REQUIRED' }]),
      );
      expect((await storedSetting()).homeIntroduction).toBe('I build reliable web applications.');
    });
  });

  describe('the required fields: name and headline cannot be blank', () => {
    it.each(['ownerName', 'headline'])('rejects a blank %s and changes nothing', async (field) => {
      await seedFullSetting();
      const { app } = buildApp();

      for (const value of ['', '   ', null]) {
        const response = await patchAsAdmin(app, { [field]: value, siteTitle: 'Changed' }).expect(
          422,
        );
        expect(response.body).toEqual(validationFailed([{ field, code: 'REQUIRED' }]));
      }
      expect(await storedSetting()).toMatchObject({
        ownerName: 'Alex Morgan',
        headline: 'Full Stack Engineer',
        siteTitle: 'Alex Morgan, Full Stack Engineer',
      });
    });

    it('names both when both are blank', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await patchAsAdmin(app, { ownerName: '', headline: '' }).expect(422);

      expect(response.body).toEqual(
        validationFailed([
          { field: 'ownerName', code: 'REQUIRED' },
          { field: 'headline', code: 'REQUIRED' },
        ]),
      );
    });
  });

  describe('limits', () => {
    it.each([
      ['ownerName', 101],
      ['headline', 151],
      ['availabilityStatement', 201],
      ['siteTitle', 151],
      ['siteDescription', 301],
      ['homeIntroduction', 20_001],
      ['aboutNarrative', 20_001],
      ['professionalBackground', 20_001],
    ])('rejects %s of %i characters as TOO_LONG and changes nothing', async (field, length) => {
      await seedFullSetting();
      const { app } = buildApp();
      const before = await storedSetting();

      const response = await patchAsAdmin(app, { [field]: 'x'.repeat(length) }).expect(422);

      expect(response.body).toEqual(validationFailed([{ field, code: 'TOO_LONG' }]));
      expect((await storedSetting()).updatedAt).toEqual(before.updatedAt);
    });

    it('accepts every value at its limit', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      await patchAsAdmin(app, {
        ownerName: 'x'.repeat(100),
        headline: 'x'.repeat(150),
        availabilityStatement: 'x'.repeat(200),
        siteTitle: 'x'.repeat(150),
        siteDescription: 'x'.repeat(300),
        homeIntroduction: 'x'.repeat(20_000),
        professionalLinks: [{ label: 'x'.repeat(50), address: 'https://example.com' }],
        publicContactDetails: [{ label: 'x'.repeat(50), value: 'x'.repeat(200) }],
      }).expect(200);
    });

    it('rejects an oversized list entry', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await patchAsAdmin(app, {
        publicContactDetails: [{ label: 'Email', value: 'x'.repeat(201) }],
      }).expect(422);

      expect(response.body).toEqual(
        validationFailed([{ field: 'publicContactDetails[0].value', code: 'TOO_LONG' }]),
      );
    });

    it('refuses a request body that is too large before it is read (413)', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await patchAsAdmin(app, { homeIntroduction: 'x'.repeat(150_000) }).expect(
        413,
      );

      expect(response.body.error.code).toBe('REQUEST_TOO_LARGE');
    });
  });

  describe('unknown and read-only fields', () => {
    it('rejects an unknown field', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await patchAsAdmin(app, { unknownField: 'test' }).expect(422);

      expect(response.body).toEqual(
        validationFailed([{ field: 'unknownField', code: 'UNKNOWN_FIELD' }]),
      );
    });

    it.each(['id', 'createdAt', 'updatedAt'])('rejects %s as read-only', async (field) => {
      await seedFullSetting();
      const { app } = buildApp();
      const before = await storedSetting();

      const response = await patchAsAdmin(app, { [field]: '2026-01-01T00:00:00.000Z' }).expect(422);

      expect(response.body).toEqual(validationFailed([{ field, code: 'READ_ONLY' }]));
      expect(await storedSetting()).toEqual(before);
    });

    it('rejects a read-only field next to valid ones, and applies none of them', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await patchAsAdmin(app, {
        headline: 'Changed',
        createdAt: '2026-01-01T00:00:00.000Z',
      }).expect(422);

      expect(response.body).toEqual(validationFailed([{ field: 'createdAt', code: 'READ_ONLY' }]));
      expect((await storedSetting()).headline).toBe('Full Stack Engineer');
    });

    it('does not let the private change list be written through the API', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await patchAsAdmin(app, {
        contentAreaChanges: [{ area: 'settings', lastChangedAt: '2020-01-01T00:00:00.000Z' }],
      }).expect(422);

      expect(response.body).toEqual(
        validationFailed([{ field: 'contentAreaChanges', code: 'UNKNOWN_FIELD' }]),
      );
      expect(await storedAreas()).toEqual([]);
    });

    it('does not accept the images here: they have their own endpoints (Phase 9)', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await patchAsAdmin(app, {
        profileImage: null,
        defaultShareImage: null,
      }).expect(422);

      expect(response.body).toEqual(
        validationFailed([
          { field: 'profileImage', code: 'UNKNOWN_FIELD' },
          { field: 'defaultShareImage', code: 'UNKNOWN_FIELD' },
        ]),
      );
    });

    it('has no skills field: skills are their own module (M7.2), so a skills list is unknown', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const blank = await patchAsAdmin(app, { skills: ['', 'React'] }).expect(422);
      const valid = await patchAsAdmin(app, { skills: ['React', 'Node.js'] }).expect(422);

      expect(blank.body).toEqual(validationFailed([{ field: 'skills', code: 'UNKNOWN_FIELD' }]));
      expect(valid.body).toEqual(validationFailed([{ field: 'skills', code: 'UNKNOWN_FIELD' }]));
    });
  });

  describe('malformed requests', () => {
    it('rejects JSON that cannot be read (400 MALFORMED_REQUEST)', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await request(app)
        .patch(ADMIN_PATH)
        .set('Cookie', cookie())
        .set('Origin', SITE)
        .set('Content-Type', 'application/json')
        .send('{"headline": ')
        .expect(400);

      expect(response.body.error.code).toBe('MALFORMED_REQUEST');
    });

    it('rejects a body that is not JSON (415 UNSUPPORTED_CONTENT_TYPE)', async () => {
      await seedFullSetting();
      const { app } = buildApp();

      const response = await request(app)
        .patch(ADMIN_PATH)
        .set('Cookie', cookie())
        .set('Origin', SITE)
        .set('Content-Type', 'text/plain')
        .send('headline=Changed')
        .expect(415);

      expect(response.body.error.code).toBe('UNSUPPORTED_CONTENT_TYPE');
      expect((await storedSetting()).headline).toBe('Full Stack Engineer');
    });
  });

  describe('what the answer never contains', () => {
    it('has no private field, whatever was changed, and no recorded change time', async () => {
      await seedFullSetting();
      await SettingModel.collection.updateOne(
        { _id: SETTING_ID },
        { $set: { internalNotes: 'CANARY-internalNotes' } },
      );
      const { app } = buildApp();

      const response = await patchAsAdmin(app, { headline: 'Changed' }).expect(200);

      expect(await storedAreas()).toHaveLength(1);
      for (const name of PRIVATE_TEXT)
        expect(response.text, `"${name}" leaked`).not.toContain(name);
      expect(response.text).not.toContain('CANARY');
      expect(response.text).not.toContain(TRACKED_AT.toISOString());
      expect(Object.keys(response.body.data).sort()).toEqual(ADMIN_FIELDS);
    });
  });
});

describe('content change tracking through ADM-SET-02 (ADR-24)', () => {
  it('records the settings area after a successful change', async () => {
    await seedFullSetting();
    const { app } = buildApp();

    await patchAsAdmin(app, { headline: 'Changed' }).expect(200);

    expect(await storedAreas()).toEqual([{ area: 'settings', lastChangedAt: TRACKED_AT }]);
  });

  it('records a change that only clears values', async () => {
    await seedFullSetting();
    const { app } = buildApp();

    await patchAsAdmin(app, { homeIntroduction: null, professionalLinks: null }).expect(200);

    expect(await storedAreas()).toEqual([{ area: 'settings', lastChangedAt: TRACKED_AT }]);
  });

  it('keeps one entry for the area however often it changes', async () => {
    await seedFullSetting();
    const { app } = buildApp();

    await patchAsAdmin(app, { headline: 'One' }).expect(200);
    await patchAsAdmin(app, { headline: 'Two' }).expect(200);

    expect(await storedAreas()).toHaveLength(1);
  });

  it.each([
    [
      'a request with no session',
      (app: Express) => request(app).patch(ADMIN_PATH).set('Origin', SITE).send({ headline: 'X' }),
    ],
    [
      'a cross-site request',
      (app: Express) => patchAsAdmin(app, { headline: 'X' }, 'https://evil.example'),
    ],
    [
      'a body with an unknown field',
      (app: Express) => patchAsAdmin(app, { headline: 'X', unknownField: 1 }),
    ],
    ['a body with a read-only field', (app: Express) => patchAsAdmin(app, { id: 'X' })],
    ['a blank headline', (app: Express) => patchAsAdmin(app, { headline: '' })],
    [
      'a blank list entry',
      (app: Express) => patchAsAdmin(app, { publicContactDetails: [{ label: '', value: 'x' }] }),
    ],
  ])('records nothing for %s', async (_name, send) => {
    await seedFullSetting();
    const { app, entries } = buildApp();

    const response = await send(app);

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(await storedAreas()).toEqual([]);
    expect(entries.some((entry) => entry.event === 'admin_change')).toBe(false);
  });

  it('records nothing for a read', async () => {
    await seedFullSetting();
    const { app } = buildApp();

    await readAsAdmin(app).expect(200);
    await readPublic(app).expect(200);

    expect(await storedAreas()).toEqual([]);
  });

  it('a tracker failure is logged and the change still succeeds', async () => {
    await seedFullSetting();
    const { app, entries } = buildApp({
      trackerStore: { recordAreaChange: () => Promise.reject(new Error('tracking store is down')) },
    });

    const response = await patchAsAdmin(app, { headline: 'Changed despite the failure' }).expect(
      200,
    );

    expect(response.body.data.headline).toBe('Changed despite the failure');
    expect((await storedSetting()).headline).toBe('Changed despite the failure');
    expect((await readPublic(app).expect(200)).body.data.headline).toBe(
      'Changed despite the failure',
    );
    expect(await storedAreas()).toEqual([]);
    expect(entries.filter((entry) => entry.event === 'content_change_tracking_failed')).toEqual([
      expect.objectContaining({
        level: 'error',
        area: 'settings',
        error: expect.objectContaining({ message: 'tracking store is down' }),
      }),
    ]);
  });

  it('a tracker failure leaves nothing about the failure in the response', async () => {
    await seedFullSetting();
    const { app } = buildApp({
      trackerStore: { recordAreaChange: () => Promise.reject(new Error('tracking store is down')) },
    });

    const response = await patchAsAdmin(app, { headline: 'Changed' }).expect(200);

    expect(response.text).not.toContain('tracking');
    expect(response.text).not.toContain('store is down');
    expect(Object.keys(response.body.data).sort()).toEqual(ADMIN_FIELDS);
  });

  it('the next change records the area again, so a stale date is corrected', async () => {
    await seedFullSetting();
    const failing = buildApp({
      trackerStore: { recordAreaChange: () => Promise.reject(new Error('down')) },
    });
    await patchAsAdmin(failing.app, { headline: 'One' }).expect(200);
    expect(await storedAreas()).toEqual([]);

    await patchAsAdmin(buildApp().app, { headline: 'Two' }).expect(200);

    expect(await storedAreas()).toEqual([{ area: 'settings', lastChangedAt: TRACKED_AT }]);
  });
});

describe('the change tracker is called by services only', () => {
  const modulesFolder = fileURLToPath(new URL('./modules', import.meta.url));
  // Paths are compared with "/" on every platform: on Windows readdirSync returns "\\".
  const files = readdirSync(modulesFolder, { recursive: true }).map((path) =>
    String(path).split(sep).join('/'),
  );
  const read = (path: string) =>
    readFileSync(join(modulesFolder, path), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
  const controllersAndRoutes = files.filter(
    (path) => path.endsWith('.controller.ts') || path.endsWith('.routes.ts'),
  );

  it('finds the controllers and routes it is meant to read', () => {
    expect(controllersAndRoutes).toEqual(
      expect.arrayContaining([
        'settings/settings.controller.ts',
        'settings/settings.routes.ts',
        'auth/auth.controller.ts',
      ]),
    );
  });

  it.each(controllersAndRoutes)('%s does not use the change tracker', (path) => {
    const code = read(path);

    expect(code).not.toMatch(/change-tracking/);
    expect(code).not.toMatch(/recordChange|recordAreaChange|ContentChangeTracker/);
  });

  it('the Settings service does call it, so the scan above is looking for something real', () => {
    expect(read('settings/settings.service.ts')).toMatch(
      /changeTracker\.recordChange\('settings'\)/,
    );
  });
});
