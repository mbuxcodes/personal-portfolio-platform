import type { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, type Database } from '#database/database-connection';
import { createSessionGuard } from '#middleware/session-guard';
import { registerAuthRoutes } from '#modules/auth/auth.routes';
import { createAuthService } from '#modules/auth/auth.service';
import { userRepository } from '#modules/users/users.repository';
import { createUserService } from '#modules/users/users.service';
import { createAuditLog } from '#utils/audit-log';
import { hashPassword } from '#utils/password-protection';
import { createApp } from './app.js';
import { AUTH_GROUP_PATH } from './route-groups.js';
import {
  SERVER_START_TIMEOUT_MS,
  startTestServer,
  testDatabaseUrl,
} from '../test/database-harness.js';
import { createMemoryLogger } from '../test/memory-logger.js';
import { createTestPipelineConfig } from '../test/pipeline-config.js';

/**
 * AUTH-01 when the database stops answering in the middle of the server's life (M5.2,
 * ARCHITECTURE_DESIGN.md Section 12.2): the connection is open and working, a User exists, and then
 * the database process is stopped. The next sign-in must be `503 SERVICE_UNAVAILABLE`, logged at
 * error level, and never a `401` (which would blame the Admin), a `500`, a hang, or a session.
 */
const EMAIL = 'owner@portfolio.test';
const PASSWORD = 'Canary-Passw0rd-XYZ-98765';

let mongod: MongoMemoryServer;
let database: Database;
let url = '';
let entriesBeforeDrop = 0;
const memory = createMemoryLogger();

const SESSION = {
  accessTokenSecret: 'test-access-secret-0123456789abcdef',
  refreshTokenSecret: 'test-refresh-secret-fedcba9876543210',
  accessTokenTtlSeconds: 900,
  inactivityLimitSeconds: 7200,
  maxLifetimeSeconds: 86_400,
};

function createSignInApp() {
  const userService = createUserService({ auditLog: createAuditLog(memory.logger) });
  const authService = createAuthService({ userService, session: SESSION });
  return createApp({
    logger: memory.logger,
    trustProxyHops: 0,
    pipeline: createTestPipelineConfig(),
    sessionGuard: createSessionGuard({ authService, logger: memory.logger }),
    registerRoutes: (groups, protections) =>
      registerAuthRoutes(groups, protections, { authService, logger: memory.logger }),
  });
}

const signIn = (app: ReturnType<typeof createApp>, email: string) =>
  request(app)
    .post(`${AUTH_GROUP_PATH}/login`)
    .set('Content-Type', 'application/json')
    .send(JSON.stringify({ email, password: PASSWORD }));

beforeAll(async () => {
  mongod = await startTestServer();
  url = testDatabaseUrl(mongod);
  database = createDatabase({
    url,
    logger: memory.logger,
    serverSelectionTimeoutMs: 1000,
    closeTimeoutMs: 1000,
  });
  await database.connect();
  await userRepository.create({ email: EMAIL, passwordHash: await hashPassword(PASSWORD) });
}, SERVER_START_TIMEOUT_MS);

afterAll(async () => {
  await database.disconnect();
  await mongod.stop();
}, SERVER_START_TIMEOUT_MS);

describe('AUTH-01: the database goes away during the server’s life', () => {
  it('works while the database is there', async () => {
    const app = createSignInApp();

    await signIn(app, EMAIL).expect(200);
  });

  it('answers 503 SERVICE_UNAVAILABLE, with no session, once the connection drops', async () => {
    const app = createSignInApp();
    entriesBeforeDrop = memory.entries.length;
    await mongod.stop();

    const known = await signIn(app, EMAIL);
    const unknown = await signIn(app, 'nobody@portfolio.test');

    for (const response of [known, unknown]) {
      expect(response.status).toBe(503);
      expect(response.body).toEqual({
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'The service is temporarily unable to complete this request. Please try again.',
          requestId: expect.stringMatching(/^req_[0-9a-f]+$/),
        },
      });
      expect(response.headers['set-cookie']).toBeUndefined();
    }
  }, 60_000);

  it('logs each failure at error level with its code, and leaks neither the connection nor a credential', () => {
    const afterDrop = memory.entries.slice(entriesBeforeDrop);
    const failures = afterDrop.filter(
      (entry) => entry.event === 'request_failed' && entry.code === 'SERVICE_UNAVAILABLE',
    );

    expect(failures).toHaveLength(2);
    for (const failure of failures) {
      expect(failure).toMatchObject({ level: 'error', status: 503 });
    }
    const log = JSON.stringify(afterDrop);
    expect(log).not.toContain(PASSWORD);
    expect(log).not.toContain(EMAIL);
    expect(log).not.toContain(url);
    expect(log).not.toContain('127.0.0.1');
    // Nothing blames the Admin: no failure and no success is logged for an outage.
    expect(
      afterDrop.map((entry) => entry.event).filter((event) => event.startsWith('sign_in_')),
    ).toEqual([]);
  });
});
