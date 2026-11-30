import mongoose from 'mongoose';
import { afterAll, describe, expect, it } from 'vitest';
import {
  describeServer,
  PINNED_MONGODB_VERSION,
  resetDatabase,
  useTestDatabase,
} from './database-harness.js';

const database = useTestDatabase();

const probe = () => mongoose.connection.collection('harness_probe');
const other = () => mongoose.connection.collection('harness_other');

describe('real database test harness', () => {
  it('runs a real MongoDB server at the pinned version with the hosted storage engine', async () => {
    const { version, storageEngine } = await describeServer();

    expect(PINNED_MONGODB_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(version).toBe(PINNED_MONGODB_VERSION);
    expect(storageEngine).toBe('wiredTiger');
  });

  it('connects through the application connection module and logs its lifecycle', () => {
    expect(mongoose.connection.readyState).toBe(1);
    expect(database.events()).toEqual([
      'database_connecting',
      'database_connected',
      'database_indexes_ready',
    ]);
    expect(database.output()).not.toContain(database.url);
  });

  it('resets on request and keeps the indexes', async () => {
    await probe().createIndex({ marker: 1 }, { unique: true, name: 'marker_unique' });
    await probe().insertOne({ marker: 'one' });

    await resetDatabase();

    await expect(probe().countDocuments()).resolves.toBe(0);
    const indexes = await probe().indexes();
    expect(indexes.map((index) => index.name)).toContain('marker_unique');

    await probe().insertOne({ marker: 'one' });
    await expect(probe().insertOne({ marker: 'one' })).rejects.toMatchObject({ code: 11000 });
  });
});

describe('reset between tests', () => {
  // The harness empties every collection after each test. The check runs after the last test of
  // this group, and does not depend on the order of the tests inside it.
  afterAll(async () => {
    await expect(probe().countDocuments()).resolves.toBe(0);
    await expect(other().countDocuments()).resolves.toBe(0);
  });

  it('leaves data in two collections during a test', async () => {
    await probe().insertMany([{ marker: 'a' }, { marker: 'b' }]);
    await other().insertOne({ marker: 'c' });

    await expect(probe().countDocuments()).resolves.toBe(2);
    await expect(other().countDocuments()).resolves.toBe(1);
  });

  it('leaves more data in another test', async () => {
    await other().insertOne({ marker: 'd' });

    await expect(other().countDocuments()).resolves.toBe(1);
  });
});
