import { beforeAll, describe, expect, it, vi } from 'vitest';
import { SessionExpiredError, ValidationFailedError } from '#utils/application-error';
import { createAuditLog } from '#utils/audit-log';
import { hashPassword, verifyPassword } from '#utils/password-protection';
import type { UserRecord, UserStore } from '#modules/users/users.repository';
import {
  createUserService,
  PasswordChangeIncompleteError,
  PasswordResetIncompleteError,
  type UserServiceDependencies,
} from '#modules/users/users.service';

// The type is taken from the service's own dependencies: a test of this module may not import another.
type SettingService = NonNullable<UserServiceDependencies['settings']>;
import { createMemoryLogger } from '../../../test/memory-logger.js';

/**
 * The User service of M4.4 with stand-ins for its stores, to reach what a real database cannot be
 * made to do on purpose: a write that fails part-way, and the order of the writes. The behavior
 * against a real database is tested with the operations tool (`operations-tool.test.ts`).
 */

const PASSWORD = 'Canary-Passw0rd-XYZ-98765';
const NEW_PASSWORD = 'Another-Canary-Passw0rd-54321';
const OWNER = { email: 'owner@portfolio.test', ownerName: 'Test Owner', headline: 'Engineer' };

const record = { email: OWNER.email } as unknown as UserRecord;

function setup(overrides: { users?: Partial<UserStore>; settings?: Partial<SettingService> } = {}) {
  const calls: string[] = [];
  const track = <T>(name: string, result: T) =>
    vi.fn(async () => {
      calls.push(name);
      return result;
    });

  const users = {
    read: track('users.read', null as UserRecord | null),
    create: track('users.create', record),
    validateNew: track('users.validateNew', undefined),
    findByEmailForAuthentication: track('users.findByEmailForAuthentication', null),
    changePasswordData: track('users.changePasswordData', record as UserRecord | null),
    moveSessionValidityMoment: track(
      'users.moveSessionValidityMoment',
      record as UserRecord | null,
    ),
    clearFailedAttempts: track('users.clearFailedAttempts', record as UserRecord | null),
    ...overrides.users,
  } as unknown as UserStore;
  const settings = {
    exists: track('settings.exists', false),
    validateInitial: track('settings.validateInitial', undefined),
    createInitial: track('settings.createInitial', undefined),
    ...overrides.settings,
  } as unknown as SettingService;

  const memory = createMemoryLogger();
  const now = new Date('2026-12-01T10:00:00.000Z');
  const service = createUserService({
    users,
    settings,
    auditLog: createAuditLog(memory.logger),
    now: () => now,
  });
  return { service, users, settings, calls, now, ...memory };
}

const validationFailure = (field: string) =>
  new ValidationFailedError([{ field, code: 'REQUIRED', message: 'This field is required.' }]);

describe('User service: createOwner', () => {
  it('writes the Setting first and the User last, then reports the audit event', async () => {
    const { service, calls, events } = setup();

    await expect(service.createOwner({ ...OWNER, password: PASSWORD })).resolves.toEqual({
      outcome: 'created',
    });

    expect(calls.filter((name) => name.includes('create'))).toEqual([
      'settings.createInitial',
      'users.create',
    ]);
    expect(events()).toEqual(['owner_created']);
  });

  it('hands the User store only the protected form of the password', async () => {
    const { service, users } = setup();

    await service.createOwner({ ...OWNER, password: PASSWORD });

    const [fields] = vi.mocked(users.create).mock.calls[0] ?? [];
    expect(fields?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(JSON.stringify(vi.mocked(users.create).mock.calls)).not.toContain(PASSWORD);
    expect((await verifyPassword(fields?.passwordHash ?? '', PASSWORD)).isValid).toBe(true);
  });

  it('writes nothing when a rule is broken, and reports the problems of both records together', async () => {
    const { service, calls, events } = setup({
      users: { validateNew: vi.fn().mockRejectedValue(validationFailure('email')) },
      settings: { validateInitial: vi.fn().mockRejectedValue(validationFailure('headline')) },
    });

    const result = await service.createOwner({ ...OWNER, password: PASSWORD });

    expect(result).toMatchObject({ outcome: 'invalid' });
    expect(result.outcome === 'invalid' && result.details.map(({ field }) => field)).toEqual([
      'email',
      'headline',
    ]);
    expect(calls.some((name) => name.includes('create'))).toBe(false);
    expect(events()).toEqual([]);
  });

  it('rethrows a failure that is not a validation failure, and writes nothing', async () => {
    const { service, calls } = setup({
      users: { validateNew: vi.fn().mockRejectedValue(new Error('connection lost')) },
    });

    await expect(service.createOwner({ ...OWNER, password: PASSWORD })).rejects.toThrow(
      'connection lost',
    );
    expect(calls.some((name) => name.includes('create'))).toBe(false);
  });

  it.each([
    [
      'a User',
      { users: { read: vi.fn().mockResolvedValue(record) } },
      { userExists: true, settingExists: false },
    ],
    [
      'a Setting',
      { settings: { exists: vi.fn().mockResolvedValue(true) } },
      { userExists: false, settingExists: true },
    ],
  ])('refuses, writing nothing, when %s exists', async (_name, overrides, state) => {
    const { service, calls, events } = setup(overrides);

    await expect(service.createOwner({ ...OWNER, password: PASSWORD })).resolves.toEqual({
      outcome: 'already_exists',
      ...state,
    });
    expect(calls.some((name) => name.includes('create') || name.includes('validate'))).toBe(false);
    expect(events()).toEqual([]);
  });

  it('refuses a password below the policy before it hashes or validates anything', async () => {
    const { service, calls } = setup();

    const result = await service.createOwner({ ...OWNER, password: 'short' });

    expect(result).toMatchObject({
      outcome: 'invalid',
      details: [{ field: 'password', code: 'PASSWORD_TOO_WEAK' }],
    });
    expect(calls.some((name) => name.includes('validate') || name.includes('create'))).toBe(false);
  });
});

describe('User service: resetPassword', () => {
  const withOwner = (overrides: Partial<UserStore> = {}) =>
    setup({
      users: {
        read: vi.fn().mockResolvedValue(record),
        findByEmailForAuthentication: vi.fn().mockResolvedValue({ passwordHash: '$sentinel$old' }),
        ...overrides,
      },
    });

  it('stores the password first, then moves the validity moment to now, then clears the attempts', async () => {
    const { service, calls, users, now, events } = withOwner();

    await expect(service.resetPassword(NEW_PASSWORD)).resolves.toEqual({ outcome: 'reset' });

    expect(
      calls.filter(
        (name) =>
          name.startsWith('users.') && !name.includes('read') && !name.includes('Authentication'),
      ),
    ).toEqual([
      'users.changePasswordData',
      'users.moveSessionValidityMoment',
      'users.clearFailedAttempts',
    ]);
    expect(users.moveSessionValidityMoment).toHaveBeenCalledWith(now);
    expect(events()).toEqual(['password_reset']);
  });

  it('reports a missing owner, changing and logging nothing', async () => {
    const { service, calls, events } = setup();

    await expect(service.resetPassword(NEW_PASSWORD)).resolves.toEqual({
      outcome: 'owner_missing',
    });
    expect(calls.some((name) => name.includes('change') || name.includes('move'))).toBe(false);
    expect(events()).toEqual([]);
  });

  it('says so, and logs no audit event, when the sessions could not be ended after the change', async () => {
    const { service, events } = withOwner({
      moveSessionValidityMoment: vi.fn().mockRejectedValue(new Error('connection lost')),
    });

    const failure = await service.resetPassword(NEW_PASSWORD).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(PasswordResetIncompleteError);
    expect((failure as Error).cause).toEqual(new Error('connection lost'));
    expect((failure as Error).message).not.toContain(NEW_PASSWORD);
    expect(events()).toEqual([]);
  });

  it('says so when the failed attempts could not be cleared after the change', async () => {
    const { service } = withOwner({
      clearFailedAttempts: vi.fn().mockRejectedValue(new Error('connection lost')),
    });

    await expect(service.resetPassword(NEW_PASSWORD)).rejects.toBeInstanceOf(
      PasswordResetIncompleteError,
    );
  });

  it('lets a failure of the password write itself pass unchanged: nothing was changed yet', async () => {
    const { service, users } = withOwner({
      changePasswordData: vi.fn().mockRejectedValue(new Error('connection lost')),
    });

    await expect(service.resetPassword(NEW_PASSWORD)).rejects.toThrow('connection lost');
    expect(users.moveSessionValidityMoment).not.toHaveBeenCalled();
  });
});

describe('User service: findSessionUser', () => {
  const ADMIN_ID = '000000000000000000000001';
  const validFrom = new Date('2026-12-01T09:00:00.000Z');
  const owner = {
    _id: { toString: () => ADMIN_ID },
    email: OWNER.email,
    sessionsValidFrom: validFrom,
    failedSignInCount: 3,
    lockedUntil: new Date('2026-12-01T11:00:00.000Z'),
  } as unknown as UserRecord;

  it('returns the Admin the identifier names, with only what the session checks use', async () => {
    const { service } = setup({ users: { read: vi.fn(async () => owner) } });

    const found = await service.findSessionUser(ADMIN_ID);

    expect(found).toEqual({
      _id: owner._id,
      email: OWNER.email,
      sessionsValidFrom: validFrom,
    });
    expect(Object.keys(found ?? {}).sort()).toEqual(['_id', 'email', 'sessionsValidFrom']);
  });

  it('returns null for an identifier that is not the Admin’s', async () => {
    const { service } = setup({ users: { read: vi.fn(async () => owner) } });

    expect(await service.findSessionUser('ffffffffffffffffffffffff')).toBeNull();
    expect(await service.findSessionUser('')).toBeNull();
  });

  it('returns null before the owner exists', async () => {
    const { service } = setup();

    expect(await service.findSessionUser(ADMIN_ID)).toBeNull();
  });

  it('is not affected by a sign-in block, and writes nothing', async () => {
    const { service, calls } = setup({ users: { read: vi.fn(async () => owner) } });

    expect(await service.findSessionUser(ADMIN_ID)).not.toBeNull();
    expect(calls).toEqual([]);
  });
});

describe('User service: endSessions', () => {
  it('moves the validity moment to the given time and nothing else', async () => {
    const { service, users, calls, now } = setup();

    await service.endSessions(now);

    expect(users.moveSessionValidityMoment).toHaveBeenCalledExactlyOnceWith(now);
    expect(calls).toEqual(['users.moveSessionValidityMoment']);
  });

  it('lets a failure travel up, so the caller does not claim the sessions ended', async () => {
    const { service, now } = setup({
      users: { moveSessionValidityMoment: vi.fn().mockRejectedValue(new Error('connection lost')) },
    });

    await expect(service.endSessions(now)).rejects.toThrow('connection lost');
  });
});

describe('User service: changePassword', () => {
  const ADMIN_ID = '000000000000000000000001';
  const owner = { _id: { toString: () => ADMIN_ID }, email: OWNER.email } as unknown as UserRecord;
  const MOVED = {
    sessionsValidFrom: new Date('2026-12-01T10:00:00.000Z'),
  } as unknown as UserRecord;
  const change = { currentPassword: PASSWORD, newPassword: NEW_PASSWORD };
  let currentHash = '';

  beforeAll(async () => {
    currentHash = await hashPassword(PASSWORD);
  });

  const withOwner = (overrides: Partial<UserStore> = {}) =>
    setup({
      users: {
        read: vi.fn().mockResolvedValue(owner),
        findByEmailForAuthentication: vi
          .fn()
          .mockImplementation(async () => ({ passwordHash: currentHash })),
        moveSessionValidityMoment: vi.fn().mockResolvedValue(MOVED),
        ...overrides,
      },
    });

  const writes = (calls: string[]) =>
    calls.filter(
      (name) => name === 'users.changePasswordData' || name === 'users.moveSessionValidityMoment',
    );

  it('stores the new password first, then moves the validity moment to the given time, and returns the stored moment', async () => {
    const order: string[] = [];
    const { service, users, now } = withOwner({
      changePasswordData: vi.fn().mockImplementation(async () => {
        order.push('password');
        return owner;
      }),
      moveSessionValidityMoment: vi.fn().mockImplementation(async () => {
        order.push('moment');
        return MOVED;
      }),
    });

    const moment = await service.changePassword(ADMIN_ID, change, now);

    expect(order).toEqual(['password', 'moment']);
    expect(users.moveSessionValidityMoment).toHaveBeenCalledExactlyOnceWith(now);
    expect(moment).toEqual(MOVED.sessionsValidFrom);
  });

  it('stores only the protected form, which verifies against the new password and never the plain one', async () => {
    const { service, users, now } = withOwner();

    await service.changePassword(ADMIN_ID, change, now);

    const stored = vi.mocked(users.changePasswordData).mock.calls[0]?.[0] ?? '';
    expect(stored).toMatch(/^\$argon2id\$/);
    expect(stored).not.toContain(NEW_PASSWORD);
    expect((await verifyPassword(stored, NEW_PASSWORD)).isValid).toBe(true);
  });

  it('writes nothing, and logs the refusal, when the current password is wrong', async () => {
    const { service, calls, now, events } = withOwner();

    const failure = await service
      .changePassword(
        ADMIN_ID,
        { currentPassword: 'wrong-password-123', newPassword: NEW_PASSWORD },
        now,
      )
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ValidationFailedError);
    expect((failure as ValidationFailedError).details).toEqual([
      {
        field: 'currentPassword',
        code: 'INCORRECT',
        message: 'The current password is incorrect.',
      },
    ]);
    expect(writes(calls)).toEqual([]);
    expect(events()).toEqual(['password_change_refused']);
  });

  it('writes nothing, and logs nothing, for a weak or an unchanged new password', async () => {
    for (const [newPassword, code] of [
      ['short', 'PASSWORD_TOO_WEAK'],
      [PASSWORD, 'PASSWORD_UNCHANGED'],
    ] as const) {
      const { service, calls, now, events } = withOwner();

      const failure = await service
        .changePassword(ADMIN_ID, { currentPassword: PASSWORD, newPassword }, now)
        .catch((error: unknown) => error);

      expect((failure as ValidationFailedError).details?.map((detail) => detail.code)).toEqual([
        code,
      ]);
      expect(writes(calls)).toEqual([]);
      expect(events()).toEqual([]);
    }
  });

  it('names a wrong current password and a weak new one together, and not UNCHANGED against a wrong current password', async () => {
    const { service, now } = withOwner();

    const both = await service
      .changePassword(
        ADMIN_ID,
        { currentPassword: 'wrong-password-123', newPassword: 'short' },
        now,
      )
      .catch((error: unknown) => error);
    const notUnchanged = await service
      .changePassword(
        ADMIN_ID,
        { currentPassword: 'wrong-password-123', newPassword: PASSWORD },
        now,
      )
      .catch((error: unknown) => error);

    expect((both as ValidationFailedError).details?.map((detail) => detail.code)).toEqual([
      'INCORRECT',
      'PASSWORD_TOO_WEAK',
    ]);
    expect((notUnchanged as ValidationFailedError).details?.map((detail) => detail.code)).toEqual([
      'INCORRECT',
    ]);
  });

  it('says the session is over, and writes nothing, when the owner is missing or is not the Admin of the session', async () => {
    const missing = setup();
    const stranger = withOwner();

    await expect(
      missing.service.changePassword(ADMIN_ID, change, missing.now),
    ).rejects.toBeInstanceOf(SessionExpiredError);
    await expect(
      stranger.service.changePassword('ffffffffffffffffffffffff', change, stranger.now),
    ).rejects.toBeInstanceOf(SessionExpiredError);
    expect(writes(missing.calls)).toEqual([]);
    expect(writes(stranger.calls)).toEqual([]);
  });

  it('says the session is over when the owner disappears during the change', async () => {
    const { service, users, now } = withOwner({
      changePasswordData: vi.fn().mockResolvedValue(null),
    });

    await expect(service.changePassword(ADMIN_ID, change, now)).rejects.toBeInstanceOf(
      SessionExpiredError,
    );
    expect(users.moveSessionValidityMoment).not.toHaveBeenCalled();
  });

  it('says so, with the cause and no password in it, when the sessions could not be ended after the change', async () => {
    const { service, now } = withOwner({
      moveSessionValidityMoment: vi.fn().mockRejectedValue(new Error('connection lost')),
    });

    const failure = await service
      .changePassword(ADMIN_ID, change, now)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(PasswordChangeIncompleteError);
    expect((failure as Error).cause).toEqual(new Error('connection lost'));
    expect((failure as Error).message).not.toContain(NEW_PASSWORD);
    expect((failure as Error).message).not.toContain(PASSWORD);
  });

  it('lets a failure of the password write itself pass unchanged: nothing was changed yet', async () => {
    const { service, users, now } = withOwner({
      changePasswordData: vi.fn().mockRejectedValue(new Error('connection lost')),
    });

    await expect(service.changePassword(ADMIN_ID, change, now)).rejects.toThrow('connection lost');
    expect(users.moveSessionValidityMoment).not.toHaveBeenCalled();
  });

  it('does not clear the failed sign-in count: the Admin proved nothing about a guesser', async () => {
    const { service, users, now } = withOwner();

    await service.changePassword(ADMIN_ID, change, now);

    expect(users.clearFailedAttempts).not.toHaveBeenCalled();
  });
});
