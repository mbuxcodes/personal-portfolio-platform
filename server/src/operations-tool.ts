import { InvalidConfigurationError, loadConfig, type Config } from '#config/configuration';
import {
  createDatabase,
  DatabaseConnectionError,
  DatabaseIndexError,
  type Database,
  type DatabaseOptions,
} from '#database/database-connection';
import {
  createUserService,
  PasswordResetIncompleteError,
  type OwnerSetupState,
  type UserService,
} from '#modules/users/users.service';
import type { ErrorDetail } from '#utils/application-error';
import { createAuditLog } from '#utils/audit-log';
import { createLogger, describeError, type Logger } from '#utils/logger';
import { configureLogging } from './configure-logging.js';
import { PromptCancelledError, type Prompter } from './terminal-prompts.js';

/**
 * The operations tool (M4.4, TD-034): two commands that the owner runs from a terminal, outside
 * the product, where the server's configuration is available. It is not a product feature. It
 * opens no network port, adds no endpoint, and has no default credentials.
 *
 * Secrets: a password is only ever read by `Prompter.askSecret`, handed to the user service, and
 * dropped. It is never part of the arguments, a message, a log entry, or an error. The arguments
 * carry the command name and nothing else, and a refused argument is never repeated, because it
 * may be a password that was typed by mistake.
 */

/** The exit codes of the tool. They are listed in README.md and must change together with it. */
export const EXIT_CODES = {
  /** The command did what it was asked. */
  success: 0,
  /** Something failed that the tool did not expect. The log has the details. */
  unexpected: 1,
  /** The command line was wrong: no command, an unknown command, or any extra argument. */
  usage: 2,
  /** The configuration is missing or invalid. The message names the variables. */
  invalidConfiguration: 3,
  /** The database could not be reached, or its indexes could not be built. */
  databaseUnavailable: 4,
  /** What was typed broke a rule: the email, the password, the name, or the headline. */
  invalidInput: 5,
  /** `create-owner` found a User or a Setting. Nothing was changed. */
  alreadyExists: 6,
  /** `reset-password` found no owner. Nothing was changed. */
  ownerMissing: 7,
  /** The person cancelled a prompt (Ctrl+C or Ctrl+D). Nothing was changed. */
  cancelled: 8,
  /** The input is not a terminal, so a password cannot be read safely. Nothing was changed. */
  notInteractive: 9,
} as const;

export type ExitCode = (typeof EXIT_CODES)[keyof typeof EXIT_CODES];

export const COMMANDS = ['create-owner', 'reset-password'] as const;
type Command = (typeof COMMANDS)[number];

const USAGE = `Usage: npm run ops -- <command>

Commands:
  create-owner     Create the owner account and the settings. Asks for the email, the password,
                   the owner name, and the headline. Refuses when either already exists.
  reset-password   Replace the owner's password. Asks for the new password. Ends every session.
  help             Show this text.

Passwords are typed at a prompt, where they are not shown. They are never accepted as arguments.
`;

export interface OperationsToolOptions {
  /** The command line after the program name. */
  argv: readonly string[];
  prompter: Prompter;
  /** Messages for the person at the terminal. */
  out: (text: string) => void;
  /** Log entries (JSON lines, or readable text in development) and error messages. */
  err: (text: string) => void;
  /** Reads the configuration. Replaceable so a test can give it its own environment. */
  loadConfig?: () => Config;
  /** Replaceable so a test can use a connection that it owns. */
  createDatabase?: (options: DatabaseOptions) => Database;
  now?: () => Date;
}

type Parsed = { kind: 'run'; command: Command } | { kind: 'help' } | { kind: 'usage'; why: string };

function parseArguments(argv: readonly string[]): Parsed {
  const [first, ...rest] = argv;
  if (first === undefined) return { kind: 'usage', why: 'No command was given.' };
  if (first === 'help' || first === '--help' || first === '-h') {
    return rest.length === 0 ? { kind: 'help' } : usageError('help takes no arguments.');
  }
  if (!(COMMANDS as readonly string[]).includes(first)) {
    // The text is not repeated: it could be anything, a password included.
    return usageError('That is not a command of this tool.');
  }
  if (rest.length > 0) {
    return usageError(
      'The commands take no arguments. A password is typed at the prompt, never on the command line.',
    );
  }
  return { kind: 'run', command: first as Command };
}

const usageError = (why: string): Parsed => ({ kind: 'usage', why });

const detailLines = (details: readonly ErrorDetail[]): string =>
  details.map((detail) => `  - ${detail.field}: ${detail.message}`).join('\n');

/** What a command needs while it runs. */
interface CommandContext {
  readonly command: Command;
  readonly users: UserService;
  readonly prompter: Prompter;
  readonly logger: Logger;
  /** A message for the person at the terminal. */
  readonly say: (text: string) => void;
  /** An error message for the person at the terminal. */
  readonly complain: (text: string) => void;
}

function refuseBecauseInvalid(
  { command, logger, complain }: CommandContext,
  details: readonly ErrorDetail[],
): ExitCode {
  logger.warn('operation_refused', {
    operation: command,
    reason: 'invalid_input',
    fields: details.map((detail) => detail.field),
  });
  complain(`Nothing was changed. What was typed breaks a rule:\n${detailLines(details)}`);
  return EXIT_CODES.invalidInput;
}

const passwordsDiffer: ErrorDetail = {
  field: 'password',
  code: 'INCORRECT',
  message: 'The two passwords differ.',
};

function refuseBecauseSetupExists(
  { command, logger, complain }: CommandContext,
  state: OwnerSetupState,
): ExitCode {
  const found =
    state.userExists && state.settingExists
      ? 'an owner account and the settings already exist'
      : state.userExists
        ? 'an owner account already exists'
        : 'the settings already exist';
  logger.warn('operation_refused', { operation: command, reason: 'already_exists' });
  complain(
    `Setup was refused: ${found}. Nothing was changed. To replace a lost password, use reset-password.`,
  );
  return EXIT_CODES.alreadyExists;
}

async function createOwner(context: CommandContext): Promise<ExitCode> {
  const { users, prompter, logger, say } = context;

  // Refuse first, so the owner does not type four answers to be turned away.
  const state = await users.getOwnerSetupState();
  if (state.userExists || state.settingExists) return refuseBecauseSetupExists(context, state);

  const email = await prompter.ask('Email: ');
  const password = await prompter.askSecret('Password (not shown): ');
  const policy = await users.checkNewPassword(password);
  if (!policy.isAcceptable) return refuseBecauseInvalid(context, policy.details);
  if ((await prompter.askSecret('Repeat the password: ')) !== password) {
    return refuseBecauseInvalid(context, [passwordsDiffer]);
  }
  const ownerName = await prompter.ask('Owner name: ');
  const headline = await prompter.ask('Headline: ');

  const result = await users.createOwner({ email, password, ownerName, headline });
  switch (result.outcome) {
    case 'created':
      logger.info('operation_succeeded', { operation: context.command });
      say('The owner account and the settings were created. You can now sign in.');
      return EXIT_CODES.success;
    case 'already_exists':
      return refuseBecauseSetupExists(context, result);
    case 'invalid':
      return refuseBecauseInvalid(context, result.details);
  }
}

async function resetPassword(context: CommandContext): Promise<ExitCode> {
  const { users, prompter, logger, say, complain } = context;

  const password = await prompter.askSecret('New password (not shown): ');
  if ((await prompter.askSecret('Repeat the new password: ')) !== password) {
    return refuseBecauseInvalid(context, [passwordsDiffer]);
  }

  const result = await users.resetPassword(password);
  switch (result.outcome) {
    case 'reset':
      logger.info('operation_succeeded', { operation: context.command });
      say(
        'The password was changed. Every session that began before now has ended, the failed\n' +
          'sign-in count is cleared, and any block is removed.',
      );
      return EXIT_CODES.success;
    case 'owner_missing':
      logger.warn('operation_refused', { operation: context.command, reason: 'owner_missing' });
      complain('There is no owner account yet. Run create-owner first. Nothing was changed.');
      return EXIT_CODES.ownerMissing;
    case 'invalid':
      return refuseBecauseInvalid(context, result.details);
  }
}

/** Turns whatever a command threw into a message, a log entry, and an exit code. */
function failureOf(error: unknown, { command, logger, complain }: CommandContext): ExitCode {
  if (error instanceof PromptCancelledError) {
    logger.warn('operation_refused', { operation: command, reason: 'cancelled' });
    complain('Cancelled. Nothing was changed.');
    return EXIT_CODES.cancelled;
  }
  if (error instanceof PasswordResetIncompleteError) {
    logger.error('operation_failed', {
      operation: command,
      reason: 'reset_incomplete',
      error: describeError(error.cause),
    });
    complain(
      'The password was changed, but ending the sessions did not finish. Run reset-password\n' +
        'again, with a different password, to finish. See the log for details.',
    );
    return EXIT_CODES.unexpected;
  }
  logger.error('operation_failed', { operation: command, error: describeError(error) });
  complain('The command failed unexpectedly. See the log for details.');
  return EXIT_CODES.unexpected;
}

/**
 * Runs one command and returns its exit code. It never calls `process.exit`: the entry does, once
 * everything is written. The database connection is closed on every path that opened it.
 */
export async function runOperationsTool(options: OperationsToolOptions): Promise<ExitCode> {
  const { argv, prompter, out, err } = options;
  const say = (text: string): void => out(`${text}\n`);
  const complain = (text: string): void => err(`${text}\n`);

  const parsed = parseArguments(argv);
  if (parsed.kind === 'help') {
    out(USAGE);
    return EXIT_CODES.success;
  }
  if (parsed.kind === 'usage') {
    complain(`${parsed.why}\n\n${USAGE}`);
    return EXIT_CODES.usage;
  }
  const { command } = parsed;

  if (!prompter.isInteractive) {
    complain(
      'This tool must be run from an interactive terminal, so that a password can be typed without\n' +
        'being shown. Input from a pipe or a file is not accepted. Nothing was changed.',
    );
    return EXIT_CODES.notInteractive;
  }

  let config: Config;
  try {
    config = (options.loadConfig ?? loadConfig)();
  } catch (error) {
    if (!(error instanceof InvalidConfigurationError)) throw error;
    // The configuration decides the log level, and it is not valid, so this entry uses the defaults.
    createLogger({ write: err }).fatal('invalid_configuration', { variables: error.variables });
    complain(`The configuration is not valid. Check: ${error.variables.join(', ')}`);
    return EXIT_CODES.invalidConfiguration;
  }

  const logger = await configureLogging({ config, write: err });
  const database = (options.createDatabase ?? createDatabase)({
    url: config.database.url,
    logger,
    closeTimeoutMs: config.runtime.shutdownTimeoutMs,
  });
  const users = createUserService({ auditLog: createAuditLog(logger), now: options.now });
  const context: CommandContext = { command, users, prompter, logger, say, complain };

  try {
    try {
      await database.connect();
    } catch (error) {
      if (!(error instanceof DatabaseConnectionError || error instanceof DatabaseIndexError)) {
        throw error;
      }
      logger.fatal('operation_failed', { operation: command, reason: 'database_unavailable' });
      complain(`${error.message}. Nothing was changed. See the log for details.`);
      return EXIT_CODES.databaseUnavailable;
    }

    logger.info('operation_started', { operation: command });
    return await (command === 'create-owner' ? createOwner(context) : resetPassword(context));
  } catch (error) {
    return failureOf(error, context);
  } finally {
    await closeDatabase(database, logger);
  }
}

async function closeDatabase(database: Database, logger: Logger): Promise<void> {
  try {
    await database.disconnect();
  } catch (error) {
    // A failed close does not change the outcome of a command that already finished.
    logger.warn('database_close_failed', { error: describeError(error) });
  }
}
