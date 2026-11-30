import mongoose, { Schema } from 'mongoose';
import { describe, expect, it } from 'vitest';
import {
  ApplicationError,
  DuplicateSkillError,
  InternalError,
  ValidationFailedError,
} from '#utils/application-error';
import { translateDataErrors } from '#database/data-errors';
import { schemaOptions } from '#database/mongoose-conventions';
import { toPlainRecord, toPlainRecords } from '#database/plain-record';
import { useTestDatabase } from '../../test/database-harness.js';

useTestDatabase();

interface TopicFields {
  title: string;
}

const TopicModel = mongoose.model<TopicFields>(
  'ConventionTopic',
  new Schema<TopicFields>(
    { title: { type: String, required: true, trim: true, maxlength: 20, unique: true } },
    schemaOptions(),
  ),
);

const fieldsOf = (title: string, _id?: mongoose.Types.ObjectId) =>
  _id === undefined ? { title } : { _id, title };

/**
 * The exemplar of the repository convention (see `plain-record.ts`): thin, one per entity, only
 * the queries a service needs, every operation through `translateDataErrors`, plain data out, and
 * no business rule.
 */
function createTopicRepository() {
  return {
    async create(title: string, _id?: mongoose.Types.ObjectId) {
      const document = await translateDataErrors(() => TopicModel.create(fieldsOf(title, _id)), {
        onDuplicate: ({ details, cause }) => new DuplicateSkillError(details, { cause }),
      });
      return toPlainRecord<TopicFields>(document);
    },

    /** Same write, with no duplicate error defined for the entity. */
    async createWithoutDuplicateError(title: string, _id?: mongoose.Types.ObjectId) {
      const document = await translateDataErrors(() => TopicModel.create(fieldsOf(title, _id)));
      return toPlainRecord<TopicFields>(document);
    },

    async findByTitle(title: string) {
      const found = await translateDataErrors(() => TopicModel.findOne({ title }).lean());
      return found === null ? null : toPlainRecord<TopicFields>(found);
    },

    async listByTitle() {
      const found = await translateDataErrors(() => TopicModel.find().sort({ title: 1 }).lean());
      return toPlainRecords<TopicFields>(found);
    },
  };
}

const repository = createTopicRepository();

const failureOf = (operation: Promise<unknown>): Promise<unknown> =>
  operation.then(
    () => {
      throw new Error('The operation was expected to fail, and it succeeded');
    },
    (error: unknown) => error,
  );

describe('repository conventions', () => {
  it('returns plain data from a write', async () => {
    const record = await repository.create('Testing');

    expect(record).not.toBeInstanceOf(mongoose.Document);
    expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
    expect(record).toMatchObject({ title: 'Testing' });
    expect(record._id).toBeInstanceOf(mongoose.Types.ObjectId);
    expect(record.createdAt).toBeInstanceOf(Date);
    expect(record.updatedAt).toBeInstanceOf(Date);
    expect(record).not.toHaveProperty('__v');
    expect(record).not.toHaveProperty('save');
  });

  it('returns plain data from a read, with the version marker removed', async () => {
    await repository.create('Testing');
    const lean = await TopicModel.findOne({ title: 'Testing' }).lean();
    expect(lean).toHaveProperty('__v');

    const record = await repository.findByTitle('Testing');

    expect(record).not.toBeNull();
    expect(record).not.toBeInstanceOf(mongoose.Document);
    expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
    expect(record).not.toHaveProperty('__v');
  });

  it('returns null, not an error, when nothing matches', async () => {
    await expect(repository.findByTitle('Missing')).resolves.toBeNull();
  });

  it('returns a list of plain records in the order the query asked for', async () => {
    await repository.create('Beta');
    await repository.create('Alpha');

    const records = await repository.listByTitle();

    expect(records.map((record) => record.title)).toEqual(['Alpha', 'Beta']);
    for (const record of records) {
      expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
      expect(record).not.toHaveProperty('__v');
    }
  });

  it('stores trimmed text', async () => {
    const record = await repository.create('  Testing  ');

    expect(record.title).toBe('Testing');
  });

  it('turns a duplicate key failure into the duplicate error the entity defines', async () => {
    await repository.create('Testing');

    const failure = await failureOf(repository.create('Testing'));

    expect(failure).toBeInstanceOf(DuplicateSkillError);
    expect((failure as DuplicateSkillError).status).toBe(409);
    expect((failure as DuplicateSkillError).details).toEqual([
      { field: 'title', code: 'DUPLICATE', message: 'This value is already in use.' },
    ]);
  });

  it('turns a duplicate into a server defect when the entity defines no duplicate error', async () => {
    await repository.create('Testing');

    const failure = await failureOf(repository.createWithoutDuplicateError('Testing'));

    expect(failure).toBeInstanceOf(InternalError);
    expect((failure as ApplicationError).status).toBe(500);
  });

  it('reports a duplicate identifier under the API name id, never _id', async () => {
    const id = new mongoose.Types.ObjectId();
    await repository.create('First', id);

    const failure = await failureOf(repository.create('Second', id));

    expect(failure).toBeInstanceOf(DuplicateSkillError);
    expect((failure as DuplicateSkillError).details?.map(({ field }) => field)).toEqual(['id']);
  });

  it('turns a validation failure into a typed validation error', async () => {
    const failure = await failureOf(repository.create('x'.repeat(21)));

    expect(failure).toBeInstanceOf(ValidationFailedError);
    expect((failure as ValidationFailedError).details).toMatchObject([
      { field: 'title', code: 'TOO_LONG' },
    ]);
  });

  it('turns a missing required value into a REQUIRED detail', async () => {
    const failure = await failureOf(repository.create('   '));

    expect(failure).toBeInstanceOf(ValidationFailedError);
    expect((failure as ValidationFailedError).details).toMatchObject([
      { field: 'title', code: 'REQUIRED' },
    ]);
  });
});
