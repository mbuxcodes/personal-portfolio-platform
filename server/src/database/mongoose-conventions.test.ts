import mongoose, { Schema } from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyMongooseConventions, schemaOptions } from '#database/mongoose-conventions';
import { toPlainRecord } from '#database/plain-record';
import { useTestDatabase } from '../../test/database-harness.js';

useTestDatabase();

interface NoteFields {
  title: string;
  rank?: number;
  createdAt: Date;
  updatedAt: Date;
}

const Note = mongoose.model<NoteFields>(
  'ConventionNote',
  new Schema<NoteFields>(
    { title: { type: String, required: true }, rank: Number },
    schemaOptions(),
  ),
);

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Resolves once the clock has moved past `instant`, so a later time is strictly later. */
async function untilAfter(instant: Date): Promise<void> {
  while (Date.now() <= instant.getTime()) {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

async function failureOf(operation: PromiseLike<unknown>): Promise<Error> {
  try {
    await operation;
  } catch (error) {
    return error as Error;
  }
  throw new Error('The operation was expected to fail, and it succeeded');
}

describe('Mongoose conventions', () => {
  it('sets strict schemas and strict queries, in throw mode, as the library-wide default', () => {
    applyMongooseConventions();

    expect(mongoose.get('strict')).toBe('throw');
    expect(mongoose.get('strictQuery')).toBe('throw');
  });

  it('builds every schema with strict schemas and strict queries in throw mode', () => {
    const options = schemaOptions();

    expect(options.strict).toBe('throw');
    expect(options.strictQuery).toBe('throw');
  });

  describe('strict schemas', () => {
    it('refuse to write a field the schema does not declare', async () => {
      const failure = await failureOf(
        Note.create({ title: 'First', undeclared: 'not stored' } as never),
      );

      expect(failure.name).toBe('StrictModeError');
      await expect(Note.countDocuments()).resolves.toBe(0);
    });

    it('refuse an update of a field the schema does not declare, and change nothing', async () => {
      const created = await Note.create({ title: 'First' });

      const failure = await failureOf(
        Note.updateOne({ _id: created._id }, { $set: { undeclared: 1 } } as never),
      );

      expect(failure.name).toBe('StrictModeError');
      const stored = await Note.collection.findOne({ _id: created._id });
      expect(stored).not.toHaveProperty('undeclared');
    });
  });

  describe('strict queries', () => {
    it('refuse a filter on a field the schema does not declare, instead of dropping it', async () => {
      await Note.create([{ title: 'First' }, { title: 'Second' }]);

      const failure = await failureOf(Note.find({ undeclared: 'anything' } as never));

      expect(failure.name).toBe('StrictModeError');
    });

    it('never let a misspelled filter act on every record', async () => {
      await Note.create([{ title: 'First' }, { title: 'Second' }]);

      const deleting = await failureOf(Note.deleteMany({ titel: 'First' } as never));
      const updating = await failureOf(
        Note.updateMany({ titel: 'First' } as never, { $set: { rank: 1 } }),
      );

      expect(deleting.name).toBe('StrictModeError');
      expect(updating.name).toBe('StrictModeError');
      await expect(Note.countDocuments()).resolves.toBe(2);
      await expect(Note.countDocuments({ rank: 1 })).resolves.toBe(0);
    });

    it('still accept declared fields, the identifier, and the query operators', async () => {
      const first = await Note.create({ title: 'First', rank: 1 });
      await Note.create({ title: 'Second', rank: 2 });

      await expect(Note.find({ title: 'First' }).lean()).resolves.toHaveLength(1);
      await expect(Note.findById(first._id).lean()).resolves.toMatchObject({ title: 'First' });
      await expect(Note.find({ $or: [{ rank: 1 }, { rank: { $gt: 1 } }] })).resolves.toHaveLength(
        2,
      );
      await expect(Note.find({ createdAt: { $lte: new Date() } })).resolves.toHaveLength(2);
    });
  });

  describe('timestamps', () => {
    it('are set on creation, as dates, equal to each other', async () => {
      const created = await Note.create({ title: 'First' });

      expect(created.createdAt).toBeInstanceOf(Date);
      expect(created.updatedAt).toBeInstanceOf(Date);
      expect(created.updatedAt.getTime()).toBe(created.createdAt.getTime());
    });

    it('move updatedAt forward on an update and never change createdAt', async () => {
      const created = await Note.create({ title: 'First' });
      await untilAfter(created.updatedAt);

      const updated = await Note.findByIdAndUpdate(created._id, { rank: 2 }, { new: true }).lean();

      expect(updated?.createdAt.getTime()).toBe(created.createdAt.getTime());
      expect(updated?.updatedAt.getTime()).toBeGreaterThan(created.updatedAt.getTime());
    });

    it('are UTC whatever the time zone of the server process', async () => {
      vi.stubEnv('TZ', 'America/Los_Angeles');
      // Proves the zone took effect: a local-time bug would shift the stored instant by this much.
      expect(new Date().getTimezoneOffset()).not.toBe(0);
      const before = Date.now();

      const created = await Note.create({ title: 'First' });

      const stored = await Note.collection.findOne({ _id: created._id });
      const storedAt = (stored?.createdAt as Date).getTime();
      expect(storedAt).toBeGreaterThanOrEqual(before);
      expect(storedAt).toBeLessThanOrEqual(Date.now());

      const serialized = JSON.parse(JSON.stringify(created.toJSON())) as { createdAt: string };
      expect(serialized.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(Date.parse(serialized.createdAt)).toBe(storedAt);
    });
  });

  describe('the version marker', () => {
    it('stays in the database, where it protects arrays', async () => {
      const created = await Note.create({ title: 'First' });

      await expect(Note.collection.findOne({ _id: created._id })).resolves.toHaveProperty('__v');
    });

    it('is absent from a document serialized with toJSON or toObject', async () => {
      const created = await Note.create({ title: 'First' });

      expect(created.toJSON()).not.toHaveProperty('__v');
      expect(created.toObject()).not.toHaveProperty('__v');
    });

    it('is still on a lean read, and only the plain record conversion removes it', async () => {
      const created = await Note.create({ title: 'First' });

      const lean = await Note.findById(created._id).lean();

      expect(lean).toHaveProperty('__v');
      expect(toPlainRecord<NoteFields>(lean as object)).not.toHaveProperty('__v');
    });
  });
});
