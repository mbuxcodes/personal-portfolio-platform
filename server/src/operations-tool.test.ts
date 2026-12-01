import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '#config/configuration';
import { DatabaseConnectionError, type Database } from '#database/database-connection';
import { SETTING_ID, SettingModel } from '#modules/settings/settings.model';
import { SYSTEM_USER_ID, UserModel } from '#modules/users/users.model';
import { userRepository } from '#modules/users/users.repository';
import { verifyPassword } from '#utils/password-protection';
import { useTestDatabase } from '../test/database-harness.js';
import { createScriptedPrompter, type ScriptedPrompter } from '../test/scripted-prompter.js';
import { EXIT_CODES, runOperationsTool, type OperationsToolOptions } from './operations-tool.js';

/**
 * The operations tool (M4.4, TD-034) against a real database engine: the commands, their exit codes,
 * and the promises about secrets. The tool is given the connection that the harness already opened,
 * so every test also reads the stored documents exactly as the database holds them.
 */
const testDatabase = useTestDatabase();

// A distinctive value, so that finding it anywhere in an output is a certain leak.
const PASSWORD = 'Canary-Passw0rd-XYZ-98765';
const NEW_PASSWORD = 'Another-Canary-Passw0rd-54321';
const EMAIL = 'owner@portfolio.test';
const OWNER_NAME = 'Test Owner';
const HEADLINE = 'Software engineer';

const configEnvironment = (): Record<string, string> => ({
  NODE_ENV: 'test',
  DATABASE_URL: testDatabase.url,
  CLOUDINARY_CLOUD_NAME: 'test-cloud',
  CLOUDINARY_API_KEY: 'test-api-key',
  CLOUDINARY_API_SECRET: 'test-api-secret',
  CLOUDINARY_FOLDER: 'portfolio-test',
  ACCESS_TOKEN_SECRET: 'test-access-secret-0123456789abcdef',
  REFRESH_TOKEN_SECRET: 'test-refresh-secret-fedcba9876543210',
  SITE_URL: 'https://portfolio.test',
});

/** A connection that the test owns: it counts the calls and leaves the harness connection open. */
function countingDatabase(connect?: () => Promise<void>) {
  const calls = { connect: 0, disconnect: 0 };
  const database: Database = {
    connect: async () => {
      calls.connect += 1;
      await connect?.();
    },
    disconnect: async () => {
      calls.disconnect += 1;
    },
  };
  return { calls, database };
}

interface Run {
  code: number;
  out: string;
  err: string;
  /** Everything the run showed or logged. */
  everything: string;
  /** The log entries, parsed. They go to the error stream, like every message about a problem. */
  entries: Record<string, unknown>[];
  prompter: ScriptedPrompter;
  calls: { connect: number; disconnect: number };
}

type RunOverrides = Omit<Partial<OperationsToolOptions>, 'prompter'> & {
  prompter?: ScriptedPrompter;
};

async function run(
  argv: readonly string[],
  answers: readonly (string | Error)[],
  overrides: RunOverrides = {},
): Promise<Run> {
  const prompter = overrides.prompter ?? createScriptedPrompter(answers);
  const { calls, database } = countingDatabase();
  let out = '';
  let err = '';
  const code = await runOperationsTool({
    argv,
    prompter,
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
    loadConfig: () => loadConfig(configEnvironment()),
    createDatabase: () => database,
    ...overrides,
  });
  const entries = err
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line) as Record<string, unknown>);
  return { code, out, err, everything: `${out}${err}`, entries, prompter, calls };
}

const createOwnerAnswers = (overrides: Partial<Record<string, string>> = {}): string[] => {
  const values = {
    email: EMAIL,
    password: PASSWORD,
    repeat: PASSWORD,
    name: OWNER_NAME,
    headline: HEADLINE,
    ...overrides,
  };
  return [values.email, values.password, values.repeat, values.name, values.headline];
};

const createOwner = (overrides: Partial<Record<string, string>> = {}) =>
  run(['create-owner'], createOwnerAnswers(overrides));

const resetPassword = (password: string, repeat = password, extra: RunOverrides = {}) =>
  run(['reset-password'], [password, repeat], extra);

/** The documents exactly as the database holds them, with nothing hidden by the library. */
const stored = async () => ({
  user: await UserModel.collection.findOne({}),
  setting: await SettingModel.collection.findOne({}),
});

const storedUser = async () => {
  const { user } = await stored();
  if (user === null) throw new Error('Expected a stored User');
  return user as unknown as {
    _id: unknown;
    email: string;
    passwordHash: string;
    failedSignInCount: number;
    lockedUntil?: Date;
    sessionsValidFrom: Date;
  };
};

describe('create-owner', () => {
  it('creates the User and the Setting in an empty database, and exits with 0', async () => {
    const result = await createOwner();

    expect(result.code).toBe(EXIT_CODES.success);
    const { user, setting } = await stored();
    expect(user).toMatchObject({ email: EMAIL });
    expect(setting).toMatchObject({ ownerName: OWNER_NAME, headline: HEADLINE });
    expect(String(user?._id)).toBe(String(SYSTEM_USER_ID));
    expect(String(setting?._id)).toBe(String(SETTING_ID));
    expect(await UserModel.countDocuments()).toBe(1);
    expect(await SettingModel.countDocuments()).toBe(1);
  });

  it('asks for the email, the password twice without echo, the owner name, and the headline', async () => {
    const { prompter } = await createOwner();

    expect(prompter.asked).toEqual([
      { question: 'Email: ', secret: false },
      { question: 'Password (not shown): ', secret: true },
      { question: 'Repeat the password: ', secret: true },
      { question: 'Owner name: ', secret: false },
      { question: 'Headline: ', secret: false },
    ]);
  });

  it('stores the password only as an Argon2id hash that verifies, never as text', async () => {
    await createOwner();

    const { passwordHash } = await storedUser();
    expect(passwordHash).toMatch(/^\$argon2id\$/);
    expect((await verifyPassword(passwordHash, PASSWORD)).isValid).toBe(true);
    expect(JSON.stringify(await stored())).not.toContain(PASSWORD);
  });

  it('starts the User clean: no failed attempts, no block', async () => {
    await createOwner();

    const user = await storedUser();
    expect(user.failedSignInCount).toBe(0);
    expect(user.lockedUntil).toBeUndefined();
  });

  it('keeps the password out of the output, the log, and every message', async () => {
    const result = await createOwner();

    expect(result.everything).not.toContain(PASSWORD);
    expect(result.everything).not.toContain('argon2');
  });

  it('writes the audit event, with its source and without the email or any credential', async () => {
    const { entries, everything } = await createOwner();

    const audit = entries.filter((entry) => entry.event === 'owner_created');
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      level: 'info',
      category: 'security',
      source: 'operations_tool',
    });
    expect(typeof audit[0]?.time).toBe('string');
    expect(Object.keys(audit[0] ?? {}).sort()).toEqual([
      'category',
      'event',
      'level',
      'source',
      'time',
    ]);
    expect(everything).not.toContain(EMAIL);
  });

  it('logs through the shared logger and closes the database exactly once', async () => {
    const { entries, calls } = await createOwner();

    expect(entries.some((entry) => entry.event === 'operation_started')).toBe(true);
    expect(entries.some((entry) => entry.event === 'operation_succeeded')).toBe(true);
    expect(calls).toEqual({ connect: 1, disconnect: 1 });
  });
});

describe('create-owner: a second creation', () => {
  it('refuses, exits with the "already exists" code, and changes nothing', async () => {
    await createOwner();
    const before = await stored();

    const second = await createOwner({
      email: 'another@portfolio.test',
      password: NEW_PASSWORD,
      repeat: NEW_PASSWORD,
      name: 'Someone Else',
    });

    expect(second.code).toBe(EXIT_CODES.alreadyExists);
    expect(second.err).toContain('Nothing was changed');
    expect(await stored()).toEqual(before);
    expect(await UserModel.countDocuments()).toBe(1);
    expect(await SettingModel.countDocuments()).toBe(1);
  });

  it('refuses before asking anything, so no answer is typed for nothing', async () => {
    await createOwner();

    const second = await createOwner();

    expect(second.prompter.asked).toEqual([]);
    expect(second.entries.some((entry) => entry.event === 'owner_created')).toBe(false);
    expect(second.entries).toContainEqual(
      expect.objectContaining({ event: 'operation_refused', reason: 'already_exists' }),
    );
    expect(second.calls.disconnect).toBe(1);
  });

  it('refuses when only a User exists, and creates no Setting', async () => {
    await userRepository.create({ email: EMAIL, passwordHash: '$sentinel$hash' });

    const result = await createOwner();

    expect(result.code).toBe(EXIT_CODES.alreadyExists);
    expect(await SettingModel.countDocuments()).toBe(0);
  });

  it('refuses when only a Setting exists, and creates no User', async () => {
    await SettingModel.create({ ownerName: OWNER_NAME, headline: HEADLINE });

    const result = await createOwner();

    expect(result.code).toBe(EXIT_CODES.alreadyExists);
    expect(await UserModel.countDocuments()).toBe(0);
  });
});

describe('create-owner: input that breaks a rule', () => {
  const expectNothingStored = async () => {
    expect(await UserModel.countDocuments()).toBe(0);
    expect(await SettingModel.countDocuments()).toBe(0);
  };

  it('refuses a password below the policy before asking anything more', async () => {
    const result = await run(['create-owner'], [EMAIL, 'short']);

    expect(result.code).toBe(EXIT_CODES.invalidInput);
    expect(result.err).toContain('password');
    expect(result.prompter.asked).toHaveLength(2);
    expect(result.everything).not.toContain('short\n');
    await expectNothingStored();
  });

  it('refuses when the two passwords differ', async () => {
    const result = await createOwner({ repeat: NEW_PASSWORD });

    expect(result.code).toBe(EXIT_CODES.invalidInput);
    expect(result.everything).not.toContain(PASSWORD);
    expect(result.everything).not.toContain(NEW_PASSWORD);
    await expectNothingStored();
  });

  it('refuses a malformed email, and stores neither record', async () => {
    const result = await createOwner({ email: 'not-an-email' });

    expect(result.code).toBe(EXIT_CODES.invalidInput);
    expect(result.err).toContain('email');
    await expectNothingStored();
  });

  it.each([
    ['a blank owner name', { name: '   ' }, 'ownerName'],
    ['a headline over its limit', { headline: 'x'.repeat(151) }, 'headline'],
  ])('refuses %s, and stores neither record', async (_name, overrides, field) => {
    const result = await createOwner(overrides);

    expect(result.code).toBe(EXIT_CODES.invalidInput);
    expect(result.err).toContain(field);
    await expectNothingStored();
  });

  it('names every field that breaks a rule, in one run', async () => {
    const result = await createOwner({ email: 'nope', name: '', headline: '' });

    expect(result.code).toBe(EXIT_CODES.invalidInput);
    for (const field of ['email', 'ownerName', 'headline']) expect(result.err).toContain(field);
    await expectNothingStored();
  });

  it('never stores an account when the person cancels part-way', async () => {
    const result = await run(['create-owner'], [EMAIL, PASSWORD, PASSWORD]);

    expect(result.code).toBe(EXIT_CODES.cancelled);
    expect(result.calls.disconnect).toBe(1);
    await expectNothingStored();
  });

  it('has no default account: nothing exists until the owner types one', async () => {
    const result = await run(['create-owner'], []);

    expect(result.code).toBe(EXIT_CODES.cancelled);
    await expectNothingStored();
  });
});

describe('reset-password', () => {
  it('fails clearly, changes nothing, and exits with the "missing owner" code when there is no owner', async () => {
    const result = await resetPassword(NEW_PASSWORD);

    expect(result.code).toBe(EXIT_CODES.ownerMissing);
    expect(result.err).toContain('no owner account');
    expect(await stored()).toEqual({ user: null, setting: null });
    expect(result.entries.some((entry) => entry.event === 'password_reset')).toBe(false);
    expect(result.calls.disconnect).toBe(1);
  });

  it('asks only for the new password, twice, without echo', async () => {
    await createOwner();

    const { prompter } = await resetPassword(NEW_PASSWORD);

    expect(prompter.asked).toEqual([
      { question: 'New password (not shown): ', secret: true },
      { question: 'Repeat the new password: ', secret: true },
    ]);
  });

  it('changes the password: the old one fails verification and the new one verifies', async () => {
    await createOwner();
    const { passwordHash: before } = await storedUser();

    const result = await resetPassword(NEW_PASSWORD);

    expect(result.code).toBe(EXIT_CODES.success);
    const { passwordHash: after } = await storedUser();
    expect(after).not.toBe(before);
    expect(after).toMatch(/^\$argon2id\$/);
    expect((await verifyPassword(after, PASSWORD)).isValid).toBe(false);
    expect((await verifyPassword(after, NEW_PASSWORD)).isValid).toBe(true);
    expect(JSON.stringify(await stored())).not.toContain(NEW_PASSWORD);
  });

  it('keeps the email and the Setting as they were', async () => {
    await createOwner();
    const before = await stored();

    await resetPassword(NEW_PASSWORD);

    const after = await stored();
    expect(after.setting).toEqual(before.setting);
    expect(after.user?.email).toBe(before.user?.email);
  });

  it('clears the failed sign-in count and removes the block', async () => {
    await createOwner();
    await userRepository.recordFailedAttempt(new Date());
    await userRepository.recordFailedAttempt(new Date());
    await userRepository.setBlockTime(new Date(Date.now() + 15 * 60_000));
    expect((await storedUser()).failedSignInCount).toBe(2);

    await resetPassword(NEW_PASSWORD);

    const user = await storedUser();
    expect(user.failedSignInCount).toBe(0);
    expect(user.lockedUntil).toBeUndefined();
  });

  it('moves the session validity moment forward to now, so earlier sessions end', async () => {
    await createOwner();
    const before = (await storedUser()).sessionsValidFrom;
    // A session that began before the reset, as the sign-in of Phase 5 will issue it.
    const sessionBegan = new Date(before.getTime() + 1_000);
    const resetAt = new Date(before.getTime() + 60_000);

    await resetPassword(NEW_PASSWORD, NEW_PASSWORD, { now: () => resetAt });

    const after = (await storedUser()).sessionsValidFrom;
    expect(after.getTime()).toBe(resetAt.getTime());
    expect(after.getTime()).toBeGreaterThan(before.getTime());
    // The rule of `DATABASE_DESIGN.md` 6.1: a session that began before the moment is no longer valid.
    expect(sessionBegan.getTime()).toBeLessThan(after.getTime());
  });

  it('does not move the validity moment back when the clock is behind the stored value', async () => {
    await createOwner();
    const before = (await storedUser()).sessionsValidFrom;

    await resetPassword(NEW_PASSWORD, NEW_PASSWORD, {
      now: () => new Date(before.getTime() - 3_600_000),
    });

    expect((await storedUser()).sessionsValidFrom.getTime()).toBe(before.getTime());
  });

  it('writes the audit event and keeps the password out of every output', async () => {
    await createOwner();

    const result = await resetPassword(NEW_PASSWORD);

    const audit = result.entries.filter((entry) => entry.event === 'password_reset');
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      level: 'info',
      category: 'security',
      source: 'operations_tool',
    });
    expect(Object.keys(audit[0] ?? {}).sort()).toEqual([
      'category',
      'event',
      'level',
      'source',
      'time',
    ]);
    expect(result.everything).not.toContain(NEW_PASSWORD);
    expect(result.everything).not.toContain(PASSWORD);
    expect(result.calls).toEqual({ connect: 1, disconnect: 1 });
  });

  it('is safe to run twice: each run sets the password it is given', async () => {
    await createOwner();

    await resetPassword(NEW_PASSWORD);
    const second = await resetPassword('A-Third-Canary-Passw0rd-1');

    expect(second.code).toBe(EXIT_CODES.success);
    const { passwordHash } = await storedUser();
    expect((await verifyPassword(passwordHash, 'A-Third-Canary-Passw0rd-1')).isValid).toBe(true);
    expect((await verifyPassword(passwordHash, NEW_PASSWORD)).isValid).toBe(false);
  });
});

describe('reset-password: input that breaks a rule', () => {
  const expectUnchanged = async (before: Awaited<ReturnType<typeof stored>>) => {
    expect(await stored()).toEqual(before);
  };

  it('refuses a password below the policy, and changes nothing', async () => {
    await createOwner();
    const before = await stored();

    const result = await resetPassword('too short');

    expect(result.code).toBe(EXIT_CODES.invalidInput);
    expect(result.err).toContain('at least 12 characters');
    await expectUnchanged(before);
  });

  it('refuses the current password, and changes nothing', async () => {
    await createOwner();
    const before = await stored();

    const result = await resetPassword(PASSWORD);

    expect(result.code).toBe(EXIT_CODES.invalidInput);
    expect(result.err).toContain('different from the current password');
    expect(result.everything).not.toContain(PASSWORD);
    await expectUnchanged(before);
  });

  it('refuses when the two entries differ, and changes nothing', async () => {
    await createOwner();
    const before = await stored();

    const result = await resetPassword(NEW_PASSWORD, `${NEW_PASSWORD}-typo`);

    expect(result.code).toBe(EXIT_CODES.invalidInput);
    expect(result.everything).not.toContain(NEW_PASSWORD);
    await expectUnchanged(before);
  });

  it('changes nothing when the person cancels', async () => {
    await createOwner();
    const before = await stored();

    const result = await run(['reset-password'], []);

    expect(result.code).toBe(EXIT_CODES.cancelled);
    await expectUnchanged(before);
  });
});

describe('the command line: no password in arguments', () => {
  it.each([
    ['a flag with a value', ['create-owner', `--password=${PASSWORD}`]],
    ['a flag and a separate value', ['create-owner', '--password', PASSWORD]],
    ['a positional password', ['reset-password', PASSWORD]],
    ['an environment-style assignment', ['reset-password', `PASSWORD=${PASSWORD}`]],
  ])('refuses %s, before any connection or prompt, and never repeats it', async (_name, argv) => {
    const result = await run(argv, [PASSWORD, PASSWORD]);

    expect(result.code).toBe(EXIT_CODES.usage);
    expect(result.err).toContain('never on the command line');
    expect(result.everything).not.toContain(PASSWORD);
    expect(result.calls).toEqual({ connect: 0, disconnect: 0 });
    expect(result.prompter.asked).toEqual([]);
    expect(await stored()).toEqual({ user: null, setting: null });
  });

  it('refuses a command that is not one of the two, without repeating what was typed', async () => {
    const result = await run([PASSWORD], []);

    expect(result.code).toBe(EXIT_CODES.usage);
    expect(result.everything).not.toContain(PASSWORD);
    expect(result.calls.connect).toBe(0);
  });

  it('refuses a missing command, and shows how to use the tool', async () => {
    const result = await run([], []);

    expect(result.code).toBe(EXIT_CODES.usage);
    expect(result.err).toContain('create-owner');
    expect(result.err).toContain('reset-password');
  });

  it('shows the usage on request and exits with 0, without connecting', async () => {
    for (const argument of ['help', '--help', '-h']) {
      const result = await run([argument], []);
      expect(result.code).toBe(EXIT_CODES.success);
      expect(result.out).toContain('Usage: npm run ops -- <command>');
      expect(result.calls.connect).toBe(0);
    }
  });
});

describe('the environment of the run', () => {
  it('refuses input that is not a terminal, before any connection, because a secret cannot be hidden', async () => {
    const prompter = createScriptedPrompter([], { isInteractive: false });

    const result = await run(['create-owner'], [], { prompter });

    expect(result.code).toBe(EXIT_CODES.notInteractive);
    expect(result.err).toContain('interactive terminal');
    expect(result.calls.connect).toBe(0);
  });

  it('exits with the configuration code, naming the variables and no value', async () => {
    const result = await run(['create-owner'], [], {
      loadConfig: () =>
        loadConfig({
          ...configEnvironment(),
          DATABASE_URL: 'secret-looking-bad-value',
          SITE_URL: '',
        }),
    });

    expect(result.code).toBe(EXIT_CODES.invalidConfiguration);
    expect(result.err).toContain('DATABASE_URL');
    expect(result.err).toContain('SITE_URL');
    expect(result.everything).not.toContain('secret-looking-bad-value');
    expect(result.calls.connect).toBe(0);
  });

  it('exits with the database code when the database cannot be reached, and still closes it', async () => {
    const { calls, database } = countingDatabase(() =>
      Promise.reject(new DatabaseConnectionError(new Error('connect ECONNREFUSED'))),
    );

    const result = await run(['create-owner'], createOwnerAnswers(), {
      createDatabase: () => database,
    });

    expect(result.code).toBe(EXIT_CODES.databaseUnavailable);
    expect(result.err).toContain('Nothing was changed');
    expect(result.prompter.asked).toEqual([]);
    expect(calls).toEqual({ connect: 1, disconnect: 1 });
  });

  it('exits with the unexpected code on a failure it did not foresee, and still closes the database', async () => {
    const result = await run(['create-owner'], [], {
      prompter: createScriptedPrompter([new Error(`terminal broke while reading ${PASSWORD}`)]),
    });

    expect(result.code).toBe(EXIT_CODES.unexpected);
    expect(result.calls.disconnect).toBe(1);
    // The message of the person-facing error is fixed. The log entry carries the error, which the
    // tool never builds from a password.
    expect(result.err).toContain('failed unexpectedly');
    expect(result.out).not.toContain(PASSWORD);
  });

  it('closes the database after a failed close without changing the outcome of the command', async () => {
    const { database } = countingDatabase();
    const failing: Database = {
      connect: database.connect,
      disconnect: () => Promise.reject(new Error('close failed')),
    };

    const result = await createOwner();
    expect(result.code).toBe(EXIT_CODES.success);
    await resetPassword(NEW_PASSWORD, NEW_PASSWORD, { createDatabase: () => failing }).then(
      (second) => {
        expect(second.code).toBe(EXIT_CODES.success);
        expect(second.entries).toContainEqual(
          expect.objectContaining({ event: 'database_close_failed' }),
        );
      },
    );
  });
});

describe('the tool opens no network interface', () => {
  const sources = ['ops.ts', 'operations-tool.ts', 'terminal-prompts.ts'].map((file) => ({
    file,
    text: readFileSync(new URL(`./${file}`, import.meta.url), 'utf8'),
  }));

  it.each(sources)('$file imports no server, no router, and no listener', ({ text }) => {
    expect(text).not.toMatch(
      /from 'express'|from 'node:(http|https|net|dgram|http2)'|createServer|\.listen\(/,
    );
    expect(text).not.toMatch(/start-server|app\.js|route-groups/);
  });

  it.each(sources)(
    '$file never reads a password from the command line or the environment',
    ({ file, text }) => {
      // Only the entry reads the command line, and it passes the arguments on as a list.
      expect(text).not.toMatch(/process\.env/);
      if (file !== 'ops.ts') expect(text).not.toMatch(/process\.argv/);
    },
  );
});
