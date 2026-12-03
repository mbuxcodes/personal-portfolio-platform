import mongoose, { Schema } from 'mongoose';
import { describe, expect, it } from 'vitest';
import {
  ApplicationError,
  DuplicateSkillError,
  InternalError,
  ValidationFailedError,
} from '#utils/application-error';
import {
  translateDataError,
  translateDataErrors,
  type DuplicateTranslator,
} from '#database/data-errors';
import { schemaOptions } from '#database/mongoose-conventions';

const SENTINEL_VALUE = 'sentinel-value@example.test';

/** What the driver throws for a unique index violation. Its message repeats the rejected value. */
function duplicateKeyError(keyPattern: Record<string, number>): Error {
  return Object.assign(
    new Error(`E11000 duplicate key error collection: test.users dup key: ${SENTINEL_VALUE}`),
    { code: 11000, keyPattern, keyValue: { email: SENTINEL_VALUE } },
  );
}

interface RuleFields {
  name: string;
  level: string;
  score?: number;
  code?: string;
  tags: string[];
}

const Rule = mongoose.model<RuleFields>(
  'DataErrorRule',
  new Schema<RuleFields>(
    {
      name: { type: String, required: true, minlength: 3, maxlength: 5 },
      level: { type: String, required: true, enum: ['basic', 'advanced'] },
      score: { type: Number, min: 1, max: 10 },
      code: { type: String, match: /^[A-Z]+$/ },
      tags: {
        type: [String],
        validate: { validator: (tags: string[]) => tags.length <= 2, type: 'LIST_TOO_LONG' },
      },
    },
    schemaOptions(),
  ),
);

/** The field and code of every detail, ordered by field, so tests do not rely on library order. */
function detailsOf(error: unknown): { field: string; code: string }[] {
  expect(error).toBeInstanceOf(ValidationFailedError);
  return ((error as ValidationFailedError).details ?? [])
    .map(({ field, code }) => ({ field, code }))
    .sort((a, b) => a.field.localeCompare(b.field));
}

const asSkillDuplicate: { onDuplicate: DuplicateTranslator } = {
  onDuplicate: ({ details, cause }) => new DuplicateSkillError(details, { cause }),
};

describe('translateDataError', () => {
  describe('duplicate keys', () => {
    it('become a server defect when the entity defines no duplicate error', () => {
      const translated = translateDataError(duplicateKeyError({ email: 1 })) as ApplicationError;

      expect(translated).toBeInstanceOf(InternalError);
      expect(translated.status).toBe(500);
      expect(translated.code).toBe('INTERNAL_ERROR');
      expect(translated.details).toBeUndefined();
    });

    it('never reach the client with an internal name, a field, or the rejected value', () => {
      const translated = translateDataError(duplicateKeyError({ _id: 1 })) as ApplicationError;

      const response = JSON.stringify([translated.message, translated.details]);

      expect(response).not.toContain('_id');
      expect(response).not.toContain(SENTINEL_VALUE);
    });

    it('name the fields in the logged cause, and the stored identifier as _id', () => {
      const translated = translateDataError(duplicateKeyError({ _id: 1 })) as ApplicationError;

      expect((translated.cause as Error).message).toBe('Unique index violated on id');
    });

    it('become the typed error the entity chooses, with API field names', () => {
      const translated = translateDataError(
        duplicateKeyError({ name: 1, category: 1 }),
        asSkillDuplicate,
      ) as DuplicateSkillError;

      expect(translated).toBeInstanceOf(DuplicateSkillError);
      expect(translated.status).toBe(409);
      expect(translated.code).toBe('DUPLICATE_SKILL');
      expect(translated.details?.map(({ field, code }) => ({ field, code }))).toEqual([
        { field: 'name', code: 'DUPLICATE' },
        { field: 'category', code: 'DUPLICATE' },
      ]);
    });

    it('give the entity the conflict: fields, details, and a safe cause', () => {
      let received: unknown;

      translateDataError(duplicateKeyError({ _id: 1, email: 1 }), {
        onDuplicate: (conflict) => {
          received = conflict;
          return new InternalError();
        },
      });

      expect(received).toMatchObject({
        fields: ['id', 'email'],
        details: [
          { field: 'id', code: 'DUPLICATE' },
          { field: 'email', code: 'DUPLICATE' },
        ],
      });
      expect(JSON.stringify(received)).not.toContain(SENTINEL_VALUE);
    });

    it('still translate when the server names no fields', () => {
      const translated = translateDataError(
        Object.assign(new Error('E11000'), { code: 11000 }),
        asSkillDuplicate,
      ) as DuplicateSkillError;

      expect(translated).toBeInstanceOf(DuplicateSkillError);
      expect(translated.details).toEqual([]);
    });

    it('never carry the rejected value in the message, the details, or the cause', () => {
      const translated = translateDataError(
        duplicateKeyError({ email: 1 }),
        asSkillDuplicate,
      ) as ApplicationError;

      const everything = JSON.stringify([
        translated.message,
        translated.details,
        (translated.cause as Error).message,
      ]);

      expect(everything).not.toContain(SENTINEL_VALUE);
      expect((translated.cause as Error).message).toBe('Unique index violated on email');
    });
  });

  describe('validation failures', () => {
    it('name the field and the rule of every failure at once', () => {
      const error = new Rule({
        name: 'ab',
        level: 'expert',
        score: 11,
        code: 'abc',
        tags: ['a', 'b', 'c'],
      }).validateSync();

      expect(detailsOf(translateDataError(error))).toEqual([
        { field: 'code', code: 'INVALID_FORMAT' },
        { field: 'level', code: 'NOT_ALLOWED_VALUE' },
        { field: 'name', code: 'TOO_SHORT' },
        { field: 'score', code: 'NOT_ALLOWED_VALUE' },
        { field: 'tags', code: 'LIST_TOO_LONG' },
      ]);
    });

    it('report a missing required field as REQUIRED', () => {
      const error = new Rule({}).validateSync();

      expect(detailsOf(translateDataError(error))).toEqual([
        { field: 'level', code: 'REQUIRED' },
        { field: 'name', code: 'REQUIRED' },
      ]);
    });

    it('report a value that is too long as TOO_LONG', () => {
      const error = new Rule({ name: 'abcdef', level: 'basic' }).validateSync();

      expect(detailsOf(translateDataError(error))).toEqual([{ field: 'name', code: 'TOO_LONG' }]);
    });

    it('report a value of the wrong type as INVALID_FORMAT', () => {
      const error = new Rule({
        name: 'abc',
        level: 'basic',
        score: 'high' as unknown as number,
      }).validateSync();

      expect(detailsOf(translateDataError(error))).toEqual([
        { field: 'score', code: 'INVALID_FORMAT' },
      ]);
    });

    it('write list items as items[2], like request validation does', () => {
      const Listed = mongoose.model(
        'DataErrorListed',
        new Schema({ items: [{ type: String, maxlength: 2 }] }, schemaOptions()),
      );

      const error = new Listed({ items: ['ok', 'ok', 'too long'] }).validateSync();

      expect(detailsOf(translateDataError(error))).toEqual([
        { field: 'items[2]', code: 'TOO_LONG' },
      ]);
    });

    it('name a field inside a nested structure by its whole path', async () => {
      const Nested = mongoose.model(
        'DataErrorNested',
        new Schema(
          {
            links: [
              new Schema(
                { address: { type: String, required: true, maxlength: 5 } },
                { _id: false, strict: 'throw' },
              ),
            ],
            cover: new Schema(
              { altText: { type: String, required: true } },
              { _id: false, strict: 'throw' },
            ),
          },
          schemaOptions(),
        ),
      );

      const error = await new Nested({
        links: [{ address: 'ok' }, { address: 'too long' }],
        cover: {},
      })
        .validate()
        .catch((failure: unknown) => failure);

      expect(detailsOf(translateDataError(error))).toEqual([
        { field: 'cover.altText', code: 'REQUIRED' },
        { field: 'links[1].address', code: 'TOO_LONG' },
      ]);
    });

    it('give each detail plain wording and a status of 422', () => {
      const translated = translateDataError(new Rule({}).validateSync()) as ValidationFailedError;

      expect(translated.status).toBe(422);
      expect(translated.code).toBe('VALIDATION_FAILED');
      expect(translated.details?.map(({ message }) => message)).toEqual([
        'This field is required.',
        'This field is required.',
      ]);
    });

    it('never carry the rejected value in the cause', () => {
      const error = new Rule({ name: SENTINEL_VALUE, level: 'basic' }).validateSync();

      const translated = translateDataError(error) as ApplicationError;

      expect((translated.cause as Error).message).toBe('Schema validation failed on name');
      expect(JSON.stringify(translated.details)).not.toContain(SENTINEL_VALUE);
    });
  });

  describe('everything else', () => {
    it('returns an application error as it is', () => {
      const error = new InternalError();

      expect(translateDataError(error)).toBe(error);
    });

    it('returns an unexpected failure as it is, so it is reported as internal', () => {
      const error = new Error('connection reset');

      expect(translateDataError(error)).toBe(error);
    });

    it('returns a defect of the library as it is: strictness, casts, and bulk writes', () => {
      const strictness = Object.assign(new Error('Field `x` is not in schema'), {
        name: 'StrictModeError',
      });
      const cast = Object.assign(new Error('Cast to ObjectId failed'), { name: 'CastError' });

      expect(translateDataError(strictness)).toBe(strictness);
      expect(translateDataError(cast)).toBe(cast);
    });

    it('returns a value that is not an error as it is', () => {
      expect(translateDataError('failure')).toBe('failure');
      expect(translateDataError(null)).toBeNull();
    });
  });
});

describe('translateDataErrors', () => {
  it('returns what the operation returns', async () => {
    await expect(translateDataErrors(async () => 'stored')).resolves.toBe('stored');
  });

  it('throws the translated error', async () => {
    const failing = translateDataErrors(
      () => Promise.reject(duplicateKeyError({ name: 1 })),
      asSkillDuplicate,
    );

    await expect(failing).rejects.toBeInstanceOf(DuplicateSkillError);
  });

  it('throws an unexpected failure unchanged', async () => {
    const error = new Error('connection reset');

    await expect(translateDataErrors(() => Promise.reject(error))).rejects.toBe(error);
  });
});

describe('translateDataError: a database that cannot be reached (M5.2)', () => {
  const unreachable: [string, () => unknown][] = [
    [
      'a network failure',
      () => new mongoose.mongo.MongoNetworkError('connect ECONNREFUSED 10.0.0.9:27017'),
    ],
    ['a network timeout', () => new mongoose.mongo.MongoNetworkTimeoutError('socket timed out')],
    [
      'a failed server selection',
      () =>
        new mongoose.mongo.MongoServerSelectionError(
          'no servers at db.internal:27017',
          {} as never,
        ),
    ],
    [
      'a connection that was never opened',
      () => new mongoose.mongo.MongoNotConnectedError('Client must be connected'),
    ],
    ['a closed topology', () => new mongoose.mongo.MongoTopologyClosedError()],
    ['an operation time limit', () => new mongoose.mongo.MongoOperationTimeoutError('Timed out')],
    [
      'the library’s buffering timeout',
      () => new mongoose.Error('Operation `users.findOne()` buffering timed out after 10000ms'),
    ],
  ];

  it.each(unreachable)('turns %s into 503 SERVICE_UNAVAILABLE', (_name, create) => {
    const translated = translateDataError(create());

    expect(translated).toBeInstanceOf(ApplicationError);
    expect(translated).toMatchObject({
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      logLevel: 'error',
    });
  });

  it('keeps the kind of failure as the cause, and never the servers it names', () => {
    const translated = translateDataError(
      new mongoose.mongo.MongoServerSelectionError('no servers at db.internal:27017', {} as never),
    ) as ApplicationError;

    expect(String(translated.cause)).toContain('MongoServerSelectionError');
    expect(String(translated.cause)).not.toContain('db.internal');
  });

  it('leaves other failures as defects', () => {
    const defect = new Error('something else');

    expect(translateDataError(defect)).toBe(defect);
    expect(translateDataError(new mongoose.Error('a different library error'))).not.toBeInstanceOf(
      ApplicationError,
    );
  });

  it('reaches the caller through translateDataErrors', async () => {
    await expect(
      translateDataErrors(() => Promise.reject(new mongoose.mongo.MongoNetworkError('down'))),
    ).rejects.toMatchObject({ status: 503, code: 'SERVICE_UNAVAILABLE' });
  });
});
