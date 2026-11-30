import type { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectionCredentialsOf } from '../src/config/configuration.js';
import { createDatabase, DatabaseConnectionError } from '../src/database/database-connection.js';
import { SERVER_START_TIMEOUT_MS, startTestServer } from './database-harness.js';
import { createMemoryLogger } from './memory-logger.js';

const USER = 'sentinel-user-name';
const PASSWORD = 'sentinel/p@ss word';
const ENCODED_PASSWORD = encodeURIComponent(PASSWORD);

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await startTestServer();
}, SERVER_START_TIMEOUT_MS);

afterAll(async () => {
  await mongod.stop();
}, SERVER_START_TIMEOUT_MS);

/** The secrets the logger is given in production: the string and the credentials inside it. */
const secretsOf = (url: string): string[] => [url, ...connectionCredentialsOf(url)];

describe('connection string redaction', () => {
  it('removes the user name, the password, and the whole string from any log entry', () => {
    const url = `mongodb://${USER}:${ENCODED_PASSWORD}@db.test:27017/portfolio`;
    const { logger, output } = createMemoryLogger({ secrets: secretsOf(url) });

    logger.error('driver_failed', {
      first: `Authentication failed for ${USER}`,
      second: `bad password ${PASSWORD}`,
      third: `bad password ${ENCODED_PASSWORD}`,
      fourth: `cannot parse ${url}`,
      fifth: `bad pair ${USER}:${PASSWORD}`,
    });

    for (const secret of [USER, PASSWORD, ENCODED_PASSWORD, url]) {
      expect(output()).not.toContain(secret);
    }
  });

  it('does not log the credentials when authentication fails', async () => {
    const { port } = new URL(mongod.getUri());
    const url = `mongodb://${USER}:${ENCODED_PASSWORD}@127.0.0.1:${port}/portfolio_test?authSource=admin`;
    const { logger, output, events } = createMemoryLogger({ secrets: secretsOf(url) });
    const database = createDatabase({ url, logger, serverSelectionTimeoutMs: 5000 });

    const failure = await database.connect().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(DatabaseConnectionError);
    expect(events()).toContain('database_connection_failed');
    for (const secret of [USER, PASSWORD, ENCODED_PASSWORD, url]) {
      expect(output()).not.toContain(secret);
    }
  });
});
