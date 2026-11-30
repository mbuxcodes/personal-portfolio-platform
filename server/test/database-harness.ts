import { readFileSync } from 'node:fs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { createDatabase, type Database } from '../src/database/database-connection.js';
import { createMemoryLogger } from './memory-logger.js';

/** Starting a server can take a while the first time, when the engine files are fetched. */
export const SERVER_START_TIMEOUT_MS = 60_000;

const DATABASE_NAME = 'portfolio_test';

/**
 * The MongoDB version the tests run against. It is read from `config.mongodbMemoryServer.version`
 * in `package.json`, the entry the install step also uses to fetch the server files, so it is
 * chosen in one place. It must be a version of the line the hosted database runs (TD-013).
 */
const { config } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as { config: { mongodbMemoryServer: { version: string } } };
export const PINNED_MONGODB_VERSION = config.mongodbMemoryServer.version;

/**
 * Starts a real MongoDB server on a free port, at the pinned version and with the storage engine
 * the hosted database uses. Unique indexes, collations, and error codes therefore behave as they
 * do in production.
 */
export function startTestServer(): Promise<MongoMemoryServer> {
  return MongoMemoryServer.create({
    binary: { version: PINNED_MONGODB_VERSION },
    instance: { storageEngine: 'wiredTiger' },
  });
}

/** The connection string of the test database on a server from `startTestServer`. */
export function testDatabaseUrl(server: MongoMemoryServer): string {
  return server.getUri(DATABASE_NAME);
}

function requireDatabase() {
  const { db } = mongoose.connection;
  if (!db) throw new Error('The test database is not connected');
  return db;
}

/**
 * Removes every document from every collection. Collections and their indexes stay, so a test
 * starts from an empty database with its indexes already built.
 */
export async function resetDatabase(): Promise<void> {
  const db = requireDatabase();
  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  await Promise.all(collections.map(({ name }) => db.collection(name).deleteMany({})));
}

/** The version and storage engine of the server the tests run against. */
export async function describeServer(): Promise<{ version: string; storageEngine: string }> {
  const admin = requireDatabase().admin();
  const { version } = await admin.serverInfo();
  const status = await admin.serverStatus();
  return { version, storageEngine: status.storageEngine.name };
}

export interface TestDatabase {
  /** The connection string of the running test database. */
  readonly url: string;
  /** The names of the events the connection module logged, in order. */
  readonly events: () => string[];
  /** Everything the connection module logged, exactly as written. */
  readonly output: () => string;
}

/**
 * Gives a test file a real database. Call it once, at the top of the file or of a `describe`:
 * a MongoDB server starts before the first test and stops after the last one, the application's
 * own connection module connects to it, and every collection is emptied after each test.
 *
 * The library's default connection is process-wide, so a file that uses this must have its process
 * to itself. That is how Vitest runs files unless `isolate` is turned off, and the harness refuses
 * to start when the connection is already in use, so a change of that setting fails loudly.
 * Models are defined by the test file itself, above this call. The connection builds their indexes
 * before the first test (TD-033), so no test calls `Model.init()`.
 */
export function useTestDatabase(): TestDatabase {
  const memory = createMemoryLogger();
  let server: MongoMemoryServer | undefined;
  let database: Database | undefined;
  let url = '';

  beforeAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      throw new Error('The default connection is already in use: test files must be isolated');
    }
    server = await startTestServer();
    url = testDatabaseUrl(server);
    database = createDatabase({ url, logger: memory.logger });
    await database.connect();
  }, SERVER_START_TIMEOUT_MS);

  afterEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    try {
      await database?.disconnect();
    } finally {
      await server?.stop();
    }
  }, SERVER_START_TIMEOUT_MS);

  return {
    get url() {
      return url;
    },
    events: memory.events,
    output: memory.output,
  };
}
