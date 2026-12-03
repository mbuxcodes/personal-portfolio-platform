import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { InternalError, ValidationFailedError, type ErrorDetail } from '#utils/application-error';
import { describeError } from '#utils/logger';
import { SYSTEM_USER_ID, UserModel } from '#modules/users/users.model';
import { createUserRepository, type NewUser } from '#modules/users/users.repository';
import { useTestDatabase } from '../../../test/database-harness.js';
import { createMemoryLogger } from '../../../test/memory-logger.js';

/**
 * Data rules of the User entity (`DATABASE_DESIGN.md` Section 6.1, TD-033, TD-034), against a real
 * database engine. The DV rules that apply to User are:
 *
 * - DV-001 required fields, DV-007 valid email, DV-019 trimmed text
 * - DV-010 unique email and a single User, and the fixed identifier of TD-034
 * - the password rules of Section 6.1: never returned by default
 *
 * Not tested here: DV-017 (a hash never holds a readable password) needs the hashing of M4.3, and
 * its canary test belongs there. DV-002 to 006, 008, 009, 011 to 016, and 018 to 020 concern other
 * entities.
 */
useTestDatabase();

const repository = createUserRepository();

const HASH = '$sentinel$protected-form-of-a-password';
const NEW_HASH = '$sentinel$another-protected-form';
const EMAIL = 'owner@example.com';

const newUser = (overrides: Partial<NewUser> = {}): NewUser => ({
  email: EMAIL,
  passwordHash: HASH,
  ...overrides,
});

const failureOf = (operation: Promise<unknown>): Promise<unknown> =>
  operation.then(
    () => {
      throw new Error('The operation was expected to fail, and it succeeded');
    },
    (error: unknown) => error,
  );

const detailsOf = (failure: unknown): ErrorDetail[] => {
  expect(failure).toBeInstanceOf(ValidationFailedError);
  return [...((failure as ValidationFailedError).details ?? [])];
};

/** The stored document exactly as the database holds it, with nothing hidden by the library. */
const storedUser = () => UserModel.collection.findOne({});

describe('User: creation and defaults', () => {
  it('stores the User under the fixed identifier, with defaults, as plain data', async () => {
    const before = Date.now();

    const record = await repository.create(newUser());

    expect(record._id).toBeInstanceOf(mongoose.Types.ObjectId);
    expect(record._id.equals(SYSTEM_USER_ID)).toBe(true);
    expect(record.email).toBe(EMAIL);
    expect(record.failedSignInCount).toBe(0);
    expect(record.sessionsValidFrom.getTime()).toBeGreaterThanOrEqual(before);
    expect(record.createdAt).toBeInstanceOf(Date);
    expect(record.updatedAt).toBeInstanceOf(Date);
    expect(record).not.toHaveProperty('lastFailedSignInAt');
    expect(record).not.toHaveProperty('lockedUntil');
    expect(record).not.toHaveProperty('__v');
    expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
    expect(record).not.toBeInstanceOf(mongoose.Document);
  });

  it('accepts a session validity moment given at creation', async () => {
    const validFrom = new Date('2026-01-01T00:00:00.000Z');

    const record = await repository.create(newUser({ sessionsValidFrom: validFrom }));

    expect(record.sessionsValidFrom).toEqual(validFrom);
  });

  it('removes surrounding spaces from the email before storage (DV-019)', async () => {
    const record = await repository.create(newUser({ email: `  ${EMAIL}  ` }));

    expect(record.email).toBe(EMAIL);
    await expect(storedUser()).resolves.toMatchObject({ email: EMAIL });
  });
});

describe('User: required fields (DV-001)', () => {
  it.each(['email', 'passwordHash'] as const)('rejects a User without %s', async (field) => {
    const fields: Partial<NewUser> = newUser();
    delete fields[field];

    const failure = await failureOf(repository.create(fields as NewUser));

    expect(detailsOf(failure)).toMatchObject([{ field, code: 'REQUIRED' }]);
    await expect(UserModel.countDocuments()).resolves.toBe(0);
  });

  it.each(['email', 'passwordHash'] as const)(
    'rejects a User whose %s is empty or only blank characters',
    async (field) => {
      for (const blank of ['', '   ', '\t\n ']) {
        const failure = await failureOf(repository.create(newUser({ [field]: blank })));

        expect(detailsOf(failure)).toMatchObject([{ field, code: 'REQUIRED' }]);
      }
      await expect(UserModel.countDocuments()).resolves.toBe(0);
    },
  );

  it('rejects a failed sign-in count or session validity moment that is set to nothing', async () => {
    const failure = await failureOf(
      UserModel.create({
        ...newUser(),
        failedSignInCount: null as unknown as number,
        sessionsValidFrom: null as unknown as Date,
      }),
    );

    expect(failure).toBeInstanceOf(mongoose.Error.ValidationError);
    expect(Object.keys((failure as mongoose.Error.ValidationError).errors).sort()).toEqual([
      'failedSignInCount',
      'sessionsValidFrom',
    ]);
  });
});

describe('User: valid email (DV-007)', () => {
  it.each(['owner', 'owner@', '@example.com', 'owner@example', 'own er@example.com', 'a@@b.com'])(
    'rejects %j',
    async (email) => {
      const failure = await failureOf(repository.create(newUser({ email })));

      expect(detailsOf(failure)).toMatchObject([{ field: 'email', code: 'INVALID_FORMAT' }]);
      await expect(UserModel.countDocuments()).resolves.toBe(0);
    },
  );

  it.each(['owner@example.com', 'first.last+portfolio@sub.example.co.uk'])(
    'accepts %s',
    async (email) => {
      await expect(repository.create(newUser({ email }))).resolves.toMatchObject({ email });
    },
  );
});

describe('User: failed sign-in count', () => {
  it.each([-1, 1.5])('rejects a count of %s', async (count) => {
    const failure = await failureOf(UserModel.create({ ...newUser(), failedSignInCount: count }));

    expect(failure).toBeInstanceOf(mongoose.Error.ValidationError);
    await expect(UserModel.countDocuments()).resolves.toBe(0);
  });
});

describe('User: unique email (DV-010, TD-033)', () => {
  it('builds a unique index on email that ignores letter case before any request', async () => {
    const indexes = await UserModel.collection.indexes();

    const index = indexes.find((candidate) => candidate.name === 'email_1');

    expect(index).toMatchObject({ unique: true, collation: { locale: 'en', strength: 2 } });
  });

  it('rejects the same email in another letter case, below the application layer', async () => {
    await repository.create(newUser());
    const otherId = new mongoose.Types.ObjectId();

    // A raw driver write skips every schema rule, so only the index can reject this one.
    const failure = await UserModel.collection
      .insertOne({ _id: otherId, email: EMAIL.toUpperCase(), passwordHash: HASH })
      .catch((error: unknown) => error);

    expect(failure).toMatchObject({ code: 11000, keyPattern: { email: 1 } });
    await expect(UserModel.countDocuments()).resolves.toBe(1);
  });
});

describe('User: only one User exists (DV-010, TD-034)', () => {
  it('rejects a second User with another email', async () => {
    await repository.create(newUser());

    const failure = await failureOf(repository.create(newUser({ email: 'second@example.com' })));

    expect(failure).toBeInstanceOf(InternalError);
    expect((failure as InternalError).status).toBe(500);
    await expect(UserModel.countDocuments()).resolves.toBe(1);
    await expect(storedUser()).resolves.toMatchObject({ email: EMAIL });
  });

  it('rejects a second User with the same email', async () => {
    await repository.create(newUser());

    const failure = await failureOf(repository.create(newUser()));

    expect(failure).toBeInstanceOf(InternalError);
    await expect(UserModel.countDocuments()).resolves.toBe(1);
  });

  it('names the identifier in the failure and never a stored value', async () => {
    await repository.create(newUser());

    const failure = await failureOf(repository.create(newUser({ email: 'second@example.com' })));

    const cause = (failure as InternalError).cause as Error;
    expect(cause.message).toBe('Unique index violated on id');
    expect(cause.message).not.toContain('example.com');
    expect(cause.message).not.toContain(HASH);
  });

  it('rejects a User with any identifier but the fixed one', async () => {
    const failure = await failureOf(
      UserModel.create({ ...newUser(), _id: new mongoose.Types.ObjectId() }),
    );

    expect(failure).toBeInstanceOf(mongoose.Error.ValidationError);
    const error = (failure as mongoose.Error.ValidationError).errors._id;
    expect(error?.kind).toBe('NOT_ALLOWED_VALUE');
    await expect(UserModel.countDocuments()).resolves.toBe(0);
  });

  it('lets exactly one of several simultaneous creations succeed', async () => {
    const attempts = await Promise.allSettled(
      Array.from({ length: 8 }, (_, index) =>
        repository.create(newUser({ email: `owner${index}@example.com` })),
      ),
    );

    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
    await expect(UserModel.countDocuments()).resolves.toBe(1);
  });

  it('does not let a change replace the identifier', async () => {
    await repository.create(newUser());

    await UserModel.updateOne(
      { _id: SYSTEM_USER_ID },
      { $set: { _id: new mongoose.Types.ObjectId() } },
    );

    await expect(storedUser()).resolves.toMatchObject({ _id: SYSTEM_USER_ID });
  });
});

describe('User: the password field is never returned by default', () => {
  it('is not in the record that creation returns', async () => {
    const record = await repository.create(newUser());

    expect(record).not.toHaveProperty('passwordHash');
    expect(JSON.stringify(record)).not.toContain(HASH);
  });

  it('is stored, though, so the sign-in check can use it', async () => {
    await repository.create(newUser());

    await expect(storedUser()).resolves.toMatchObject({ passwordHash: HASH });
  });

  it('is not in the record that find by email returns', async () => {
    await repository.create(newUser());

    const record = await repository.findByEmail(EMAIL);

    expect(record).not.toBeNull();
    expect(record).not.toHaveProperty('passwordHash');
    expect(JSON.stringify(record)).not.toContain(HASH);
  });

  it('is not in a plain read of the model either', async () => {
    await repository.create(newUser());

    const lean = await UserModel.findOne({}).lean();
    const document = await UserModel.findOne({});

    expect(lean).not.toHaveProperty('passwordHash');
    expect(document?.toObject()).not.toHaveProperty('passwordHash');
    expect(JSON.stringify(document)).not.toContain(HASH);
  });

  it('is in the record only for the authentication lookup', async () => {
    await repository.create(newUser());

    const record = await repository.findByEmailForAuthentication(EMAIL);

    expect(record).toMatchObject({ email: EMAIL, passwordHash: HASH });
    expect(record).not.toHaveProperty('__v');
    expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
  });

  it('is not in the record of any operation that changes the User', async () => {
    await repository.create(newUser());
    const at = new Date('2026-06-01T10:00:00.000Z');

    const results = [
      await repository.recordFailedAttempt(at),
      await repository.setBlockTime(at),
      await repository.moveSessionValidityMoment(at),
      await repository.changePasswordData(NEW_HASH),
      await repository.clearFailedAttempts(),
    ];

    for (const result of results) {
      expect(result).not.toBeNull();
      expect(result).not.toHaveProperty('passwordHash');
      expect(JSON.stringify(result)).not.toContain(HASH);
      expect(JSON.stringify(result)).not.toContain(NEW_HASH);
    }
  });

  it('is not written to the log with a failure of the data layer', async () => {
    const memory = createMemoryLogger();
    await repository.create(newUser());

    const failure = await failureOf(repository.create(newUser()));
    memory.logger.error('user_create_failed', { error: describeError(failure) });

    expect(memory.output()).toContain('user_create_failed');
    expect(memory.output()).not.toContain(HASH);
    expect(memory.output()).not.toContain(EMAIL);
  });
});

describe('User repository: find by email', () => {
  it('finds the User by email', async () => {
    await repository.create(newUser());

    const record = await repository.findByEmail(EMAIL);

    expect(record).toMatchObject({ email: EMAIL, failedSignInCount: 0 });
    expect(record?._id.equals(SYSTEM_USER_ID)).toBe(true);
    expect(record).not.toHaveProperty('__v');
    expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
  });

  it('ignores letter case in the email', async () => {
    await repository.create(newUser());

    await expect(repository.findByEmail('OWNER@EXAMPLE.COM')).resolves.toMatchObject({
      email: EMAIL,
    });
    await expect(
      repository.findByEmailForAuthentication('Owner@Example.com'),
    ).resolves.toMatchObject({ email: EMAIL, passwordHash: HASH });
  });

  it('returns null, not an error, for an email that is not stored', async () => {
    await repository.create(newUser());

    await expect(repository.findByEmail('someone@example.com')).resolves.toBeNull();
    await expect(
      repository.findByEmailForAuthentication('someone@example.com'),
    ).resolves.toBeNull();
  });

  it('returns null when there is no User yet', async () => {
    await expect(repository.findByEmail(EMAIL)).resolves.toBeNull();
  });
});

describe('User repository: failed attempts and the block', () => {
  const FIRST = new Date('2026-06-01T10:00:00.000Z');
  const SECOND = new Date('2026-06-01T10:05:00.000Z');

  it('records a failed attempt: one more in the count, and when it happened', async () => {
    await repository.create(newUser());

    const first = await repository.recordFailedAttempt(FIRST);
    const second = await repository.recordFailedAttempt(SECOND);

    expect(first).toMatchObject({ failedSignInCount: 1, lastFailedSignInAt: FIRST });
    expect(second).toMatchObject({ failedSignInCount: 2, lastFailedSignInAt: SECOND });
    await expect(storedUser()).resolves.toMatchObject({ failedSignInCount: 2 });
  });

  it('counts simultaneous failed attempts one by one', async () => {
    await repository.create(newUser());

    await Promise.all(Array.from({ length: 12 }, () => repository.recordFailedAttempt(FIRST)));

    await expect(storedUser()).resolves.toMatchObject({ failedSignInCount: 12 });
  });

  it('sets the block time', async () => {
    await repository.create(newUser());
    const until = new Date('2026-06-01T10:15:00.000Z');

    const record = await repository.setBlockTime(until);

    expect(record).toMatchObject({ lockedUntil: until });
    await expect(storedUser()).resolves.toMatchObject({ lockedUntil: until });
  });

  it('clears the failed attempts and the block, and keeps when the last attempt happened', async () => {
    await repository.create(newUser());
    await repository.recordFailedAttempt(FIRST);
    await repository.recordFailedAttempt(SECOND);
    await repository.setBlockTime(new Date('2026-06-01T10:15:00.000Z'));

    const record = await repository.clearFailedAttempts();

    expect(record).toMatchObject({ failedSignInCount: 0, lastFailedSignInAt: SECOND });
    expect(record).not.toHaveProperty('lockedUntil');
    const stored = await storedUser();
    expect(stored).toMatchObject({ failedSignInCount: 0 });
    expect(stored).not.toHaveProperty('lockedUntil');
  });

  it('clears what is already clear without failing', async () => {
    await repository.create(newUser());

    await expect(repository.clearFailedAttempts()).resolves.toMatchObject({
      failedSignInCount: 0,
    });
  });

  it('changes nothing but the fields it names', async () => {
    const created = await repository.create(newUser());

    const record = await repository.recordFailedAttempt(FIRST);

    expect(record).toMatchObject({
      email: EMAIL,
      sessionsValidFrom: created.sessionsValidFrom,
      createdAt: created.createdAt,
    });
    await expect(storedUser()).resolves.toMatchObject({ passwordHash: HASH });
  });

  it('moves the updated time forward and keeps the created time', async () => {
    const created = await repository.create(newUser());
    await new Promise((resolve) => setTimeout(resolve, 15));

    const record = await repository.recordFailedAttempt(FIRST);

    expect(record?.createdAt).toEqual(created.createdAt);
    expect(record!.updatedAt.getTime()).toBeGreaterThan(created.updatedAt.getTime());
  });
});

describe('User repository: session validity moment', () => {
  it('moves the moment forward', async () => {
    await repository.create(newUser({ sessionsValidFrom: new Date('2026-01-01T00:00:00.000Z') }));
    const later = new Date('2026-06-01T00:00:00.000Z');

    const record = await repository.moveSessionValidityMoment(later);

    expect(record).toMatchObject({ sessionsValidFrom: later });
    await expect(storedUser()).resolves.toMatchObject({ sessionsValidFrom: later });
  });

  it('never moves the moment back, because that would revive ended sessions', async () => {
    const current = new Date('2026-06-01T00:00:00.000Z');
    await repository.create(newUser({ sessionsValidFrom: current }));

    const record = await repository.moveSessionValidityMoment(new Date('2026-01-01T00:00:00.000Z'));

    expect(record).toMatchObject({ sessionsValidFrom: current });
    await expect(storedUser()).resolves.toMatchObject({ sessionsValidFrom: current });
  });
});

describe('User repository: change password data', () => {
  it('stores the new protected password and nothing else', async () => {
    const created = await repository.create(newUser());
    await repository.recordFailedAttempt(new Date('2026-06-01T10:00:00.000Z'));

    const record = await repository.changePasswordData(NEW_HASH);

    expect(record).toMatchObject({ email: EMAIL, failedSignInCount: 1 });
    expect(record?.sessionsValidFrom).toEqual(created.sessionsValidFrom);
    await expect(storedUser()).resolves.toMatchObject({ passwordHash: NEW_HASH });
    await expect(repository.findByEmailForAuthentication(EMAIL)).resolves.toMatchObject({
      passwordHash: NEW_HASH,
    });
  });

  it.each(['', '   '])('rejects a protected password that is blank: %j', async (blank) => {
    await repository.create(newUser());

    const failure = await failureOf(repository.changePasswordData(blank));

    expect(detailsOf(failure)).toMatchObject([{ field: 'passwordHash', code: 'REQUIRED' }]);
    await expect(storedUser()).resolves.toMatchObject({ passwordHash: HASH });
  });
});

describe('User repository: when there is no User', () => {
  it('returns null from every operation that changes the User, and creates nothing', async () => {
    const at = new Date('2026-06-01T10:00:00.000Z');

    await expect(repository.recordFailedAttempt(at)).resolves.toBeNull();
    await expect(repository.clearFailedAttempts()).resolves.toBeNull();
    await expect(repository.setBlockTime(at)).resolves.toBeNull();
    await expect(repository.moveSessionValidityMoment(at)).resolves.toBeNull();
    await expect(repository.changePasswordData(NEW_HASH)).resolves.toBeNull();
    await expect(UserModel.countDocuments()).resolves.toBe(0);
  });
});

describe('User repository: read (M4.4)', () => {
  it('reads the one User without its password field, and without an email to look it up by', async () => {
    await repository.create(newUser());

    const record = await repository.read();

    expect(record).toMatchObject({ email: EMAIL, failedSignInCount: 0 });
    expect(record).not.toHaveProperty('passwordHash');
    expect(record).not.toHaveProperty('__v');
    expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
  });

  it('returns null before setup has created the User', async () => {
    await expect(repository.read()).resolves.toBeNull();
  });
});

describe('User repository: validate new fields (M4.4)', () => {
  it('stores nothing, whether the fields are valid or not', async () => {
    await repository.validateNew(newUser());
    await failureOf(repository.validateNew(newUser({ email: 'not-an-email' })));

    await expect(UserModel.countDocuments()).resolves.toBe(0);
  });

  it('applies the rules of creation and names each field, as creation would', async () => {
    const failure = await failureOf(
      repository.validateNew(newUser({ email: 'not-an-email', passwordHash: '' })),
    );

    expect(detailsOf(failure).map(({ field, code }) => ({ field, code }))).toEqual(
      expect.arrayContaining([
        { field: 'email', code: 'INVALID_FORMAT' },
        { field: 'passwordHash', code: 'REQUIRED' },
      ]),
    );
  });

  it('does not report a duplicate: the data layer stops a second User when it is stored', async () => {
    await repository.create(newUser());

    await expect(repository.validateNew(newUser())).resolves.toBeUndefined();
    await expect(UserModel.countDocuments()).resolves.toBe(1);
  });
});

describe('User repository: upgrade the password hash (M5.2, TD-026)', () => {
  it('replaces the stored hash when it is still the one that was verified', async () => {
    await repository.create(newUser());

    const replaced = await repository.upgradePasswordHash(HASH, NEW_HASH);

    expect(replaced).toBe(true);
    expect((await repository.findByEmailForAuthentication(EMAIL))?.passwordHash).toBe(NEW_HASH);
  });

  it('writes nothing when the stored hash has changed since, so a reset is never undone', async () => {
    await repository.create(newUser());
    await repository.changePasswordData('$sentinel$password-set-by-a-reset');

    const replaced = await repository.upgradePasswordHash(HASH, NEW_HASH);

    expect(replaced).toBe(false);
    expect((await repository.findByEmailForAuthentication(EMAIL))?.passwordHash).toBe(
      '$sentinel$password-set-by-a-reset',
    );
  });

  it('changes nothing else, and returns false when there is no User', async () => {
    expect(await repository.upgradePasswordHash(HASH, NEW_HASH)).toBe(false);

    await repository.create(newUser());
    await repository.recordFailedAttempt(new Date('2026-12-01T10:00:00Z'));
    await repository.upgradePasswordHash(HASH, NEW_HASH);

    const stored = await storedUser();
    expect(stored?.failedSignInCount).toBe(1);
    expect(stored?.email).toBe(EMAIL);
  });
});
