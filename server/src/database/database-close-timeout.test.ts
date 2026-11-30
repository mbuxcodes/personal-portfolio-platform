// This test force-closes the shared default connection on purpose. A connect after a forced close
// fails to build indexes with "Connection was force closed", so this test is isolated from the
// reconnect tests in database-connection.test.ts.

import type { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDatabase } from '#database/database-connection';
import {
  SERVER_START_TIMEOUT_MS,
  startTestServer,
  testDatabaseUrl,
} from '../../test/database-harness.js';
import { createMemoryLogger } from '../../test/memory-logger.js';

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await startTestServer();
}, SERVER_START_TIMEOUT_MS);

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
}, SERVER_START_TIMEOUT_MS);

const databaseEvents = (events: string[]): string[] =>
  events.filter((event) => event.startsWith('database_'));

describe('database connection', () => {
  it('forces the close shut when it takes longer than the limit', async () => {
    const { logger, events } = createMemoryLogger();
    const opened = createDatabase({ url: testDatabaseUrl(mongod), logger, closeTimeoutMs: 50 });
    await opened.connect();
    vi.spyOn(mongoose, 'disconnect').mockImplementationOnce(() => new Promise<never>(() => {}));

    await opened.disconnect();

    expect(mongoose.connection.readyState).toBe(0);
    expect(databaseEvents(events()).slice(-3)).toEqual([
      'database_closing',
      'database_close_timeout',
      'database_closed',
    ]);
  });
});
