import type { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Schema } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createDatabase,
  DatabaseConnectionError,
  type Database,
} from '#database/database-connection';
import { schemaOptions } from '#database/mongoose-conventions';
import {
  SERVER_START_TIMEOUT_MS,
  startTestServer,
  testDatabaseUrl,
} from '../../test/database-harness.js';
import { createMemoryLogger } from '../../test/memory-logger.js';

interface ProbeFields {
  name: string;
}

// A model that builds cleanly, so the connection has an index to wait for.
mongoose.model<ProbeFields>(
  'ConnectionProbe',
  new Schema<ProbeFields>({ name: { type: String, unique: true } }, schemaOptions()),
);

let mongod: MongoMemoryServer;
let database: Database | undefined;

beforeAll(async () => {
  mongod = await startTestServer();
}, SERVER_START_TIMEOUT_MS);

afterEach(async () => {
  vi.restoreAllMocks();
  await database?.disconnect();
  database = undefined;
});

afterAll(async () => {
  await mongod.stop();
}, SERVER_START_TIMEOUT_MS);

function open(options: { closeTimeoutMs?: number } = {}) {
  const memory = createMemoryLogger();
  database = createDatabase({
    url: testDatabaseUrl(mongod),
    logger: memory.logger,
    ...options,
  });
  return { database, ...memory };
}

const databaseEvents = (events: string[]): string[] =>
  events.filter((event) => event.startsWith('database_'));

describe('database connection', () => {
  it('connects, builds the indexes, and logs each step in order', async () => {
    const { database: opened, events } = open();

    await opened.connect();

    expect(mongoose.connection.readyState).toBe(1);
    expect(databaseEvents(events())).toEqual([
      'database_connecting',
      'database_connected',
      'database_indexes_ready',
    ]);
  });

  it('applies the strictness conventions when it connects', async () => {
    const { database: opened } = open();

    await opened.connect();

    expect(mongoose.get('strict')).toBe('throw');
    expect(mongoose.get('strictQuery')).toBe('throw');
  });

  it('fails with a fixed message and the driver error as the cause when unreachable', async () => {
    const memory = createMemoryLogger();
    const unreachable = createDatabase({
      url: 'mongodb://127.0.0.1:1/portfolio',
      logger: memory.logger,
      serverSelectionTimeoutMs: 500,
    });

    const failure = await unreachable.connect().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(DatabaseConnectionError);
    expect((failure as DatabaseConnectionError).message).toBe('The database could not be reached');
    expect((failure as DatabaseConnectionError).cause).toBeInstanceOf(Error);
    expect(databaseEvents(memory.events())).toEqual([
      'database_connecting',
      'database_connection_failed',
    ]);
  });

  it('logs an outage and its recovery after a successful start', async () => {
    const { database: opened, events, output } = open();
    await opened.connect();

    mongoose.connection.emit('disconnected');
    mongoose.connection.emit('reconnected');
    mongoose.connection.emit('error', new Error('socket closed'));

    expect(databaseEvents(events()).slice(-3)).toEqual([
      'database_disconnected',
      'database_reconnected',
      'database_connection_error',
    ]);
    expect(output()).toContain('socket closed');
  });

  it('closes the connection and logs it', async () => {
    const { database: opened, events } = open();
    await opened.connect();

    await opened.disconnect();

    expect(mongoose.connection.readyState).toBe(0);
    expect(databaseEvents(events()).slice(-2)).toEqual(['database_closing', 'database_closed']);
  });

  it('stops logging connection events once it is closed on purpose', async () => {
    const { database: opened, events } = open();
    await opened.connect();
    await opened.disconnect();
    const logged = events().length;

    // Node throws an 'error' event that has no listener. This listener keeps the emit from
    // throwing, so the test can check that ours, removed by the close, no longer logs.
    const unrelatedListener = (): void => undefined;
    mongoose.connection.on('error', unrelatedListener);
    mongoose.connection.emit('disconnected');
    mongoose.connection.emit('error', new Error('late'));
    mongoose.connection.off('error', unrelatedListener);

    expect(events()).toHaveLength(logged);
  });

  it('does nothing, and fails nothing, when it is closed and was never opened', async () => {
    const { database: unopened, events } = open();

    await expect(unopened.disconnect()).resolves.toBeUndefined();

    expect(events()).toEqual([]);
  });

  it('does not wait for the limit when the close is quick', async () => {
    const { database: opened, events } = open({ closeTimeoutMs: 60_000 });
    await opened.connect();

    await opened.disconnect();

    expect(events()).not.toContain('database_close_timeout');
  });

  it('reports a close that fails', async () => {
    const { database: opened } = open();
    await opened.connect();
    vi.spyOn(mongoose, 'disconnect').mockRejectedValueOnce(new Error('close failed'));

    await expect(opened.disconnect()).rejects.toThrow('close failed');
  });
});
