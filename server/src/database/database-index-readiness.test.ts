import type { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Schema } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, DatabaseIndexError } from '#database/database-connection';
import { schemaOptions } from '#database/mongoose-conventions';
import {
  SERVER_START_TIMEOUT_MS,
  startTestServer,
  testDatabaseUrl,
} from '../../test/database-harness.js';
import { createMemoryLogger } from '../../test/memory-logger.js';

/**
 * A model whose unique index cannot be built because the collection already holds duplicates.
 * The library builds a model's indexes once per process, so this scenario has a file of its own.
 */
const DUPLICATED_VALUE = 'sentinel-duplicate@example.test';

interface MemberFields {
  email: string;
}

mongoose.model<MemberFields>(
  'IndexReadinessMember',
  new Schema<MemberFields>(
    { email: { type: String, unique: true } },
    { ...schemaOptions(), collection: 'index_readiness_members' },
  ),
);

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await startTestServer();

  const seeding = await mongoose.createConnection(testDatabaseUrl(mongod)).asPromise();
  await seeding
    .collection('index_readiness_members')
    .insertMany([{ email: DUPLICATED_VALUE }, { email: DUPLICATED_VALUE }]);
  await seeding.close();
}, SERVER_START_TIMEOUT_MS);

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
}, SERVER_START_TIMEOUT_MS);

describe('index readiness', () => {
  it('refuses to finish connecting when an index cannot be built', async () => {
    const memory = createMemoryLogger();
    const database = createDatabase({ url: testDatabaseUrl(mongod), logger: memory.logger });

    const failure = await database.connect().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(DatabaseIndexError);
    expect((failure as DatabaseIndexError).models).toEqual(['IndexReadinessMember']);
    expect((failure as DatabaseIndexError).message).toBe(
      'The database indexes could not be built for: IndexReadinessMember',
    );
    expect(memory.events()).toContain('database_index_failed');
    expect(memory.events()).not.toContain('database_indexes_ready');
  });

  it('logs the model and the kind of failure, and never the stored value', async () => {
    const memory = createMemoryLogger();
    await mongoose.disconnect();
    const database = createDatabase({ url: testDatabaseUrl(mongod), logger: memory.logger });

    await database.connect().catch(() => undefined);

    const entry = memory
      .output()
      .split('\n')
      .find((line) => line.includes('database_index_failed'));
    expect(entry).toBeDefined();
    expect(JSON.parse(entry as string)).toMatchObject({
      model: 'IndexReadinessMember',
      error: { name: 'MongoServerError', code: 11000 },
    });
    expect(memory.output()).not.toContain(DUPLICATED_VALUE);
  });
});
