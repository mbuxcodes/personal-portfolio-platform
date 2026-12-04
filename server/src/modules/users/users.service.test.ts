import { describe, expect, it, vi } from 'vitest';
import { ValidationFailedError } from '#utils/application-error';
import { createAuditLog } from '#utils/audit-log';
import { verifyPassword } from '#utils/password-protection';
import type { UserRecord, UserStore } from '#modules/users/users.repository';
import {
  createUserService,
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
