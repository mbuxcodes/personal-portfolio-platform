import mongoose from 'mongoose';
import { describeError, type LogFields, type Logger } from '#utils/logger';
import { applyMongooseConventions } from '#database/mongoose-conventions';

/**
 * Driver limits, fixed here because they protect the server and do not differ per deployment
 * (ARCHITECTURE_DESIGN.md Section 14: configuration is for what differs per environment). One
 * instance with one administrator needs a small pool. A deployment that proves it needs other
 * values promotes these to configuration, in the three places TD-046 names.
 */
const DEFAULT_SERVER_SELECTION_TIMEOUT_MS = 10_000;
const CONNECT_TIMEOUT_MS = 10_000;
const SOCKET_TIMEOUT_MS = 45_000;
const MAX_POOL_SIZE = 10;

/** How long a close may take before it is forced, unless the caller gives its own limit. */
const DEFAULT_CLOSE_TIMEOUT_MS = 10_000;

/** The connection state of a connection that is closed or was never opened. */
const DISCONNECTED = 0;

/**
 * Thrown by `connect` when the database cannot be reached. The message is fixed and carries no
 * connection detail. The driver's own error is the `cause`.
 */
export class DatabaseConnectionError extends Error {
  constructor(cause: unknown) {
    super('The database could not be reached', { cause });
    this.name = 'DatabaseConnectionError';
  }
}

/**
 * Thrown by `connect` when the indexes of one or more models could not be built. The message names
 * the models and nothing else.
 */
export class DatabaseIndexError extends Error {
  readonly models: readonly string[];

  constructor(models: readonly string[]) {
    super(`The database indexes could not be built for: ${models.join(', ')}`);
    this.name = 'DatabaseIndexError';
    this.models = models;
  }
}

export interface DatabaseOptions {
  /** Secret: the connection string carries credentials. It is never logged. */
  url: string;
  logger: Logger;
  /** How long a close waits before it is forced. Defaults to ten seconds. */
  closeTimeoutMs?: number;
  /** Replaceable so a test of an unreachable database does not wait for the full default. */
  serverSelectionTimeoutMs?: number;
}

export interface Database {
  /**
   * Opens the connection and builds every registered model's indexes.
   * @throws DatabaseConnectionError when the database cannot be reached.
   * @throws DatabaseIndexError when any index cannot be built.
   */
  connect(): Promise<void>;
  /** Closes the connection. Safe to call when it never opened or is already closed. */
  disconnect(): Promise<void>;
}

/**
 * What is safe to log about an index build failure. The library's message repeats the stored
 * value that broke a unique index, such as an email address, so only the kind of failure and the
 * names of the fields are written (ARCHITECTURE_DESIGN.md 15.3).
 */
function describeIndexFailure(reason: unknown): LogFields {
  if (typeof reason !== 'object' || reason === null) return { name: 'NonError' };
  const { name, code, keyPattern } = reason as {
    name?: unknown;
    code?: unknown;
    keyPattern?: unknown;
  };
  return {
    name: typeof name === 'string' ? name : 'Error',
    code: typeof code === 'number' ? code : undefined,
    fields:
      typeof keyPattern === 'object' && keyPattern !== null ? Object.keys(keyPattern) : undefined,
  };
}

/**
 * The one database connection of the server (ARCHITECTURE_DESIGN.md Section 7.5). It uses the
 * library's default connection, so the models of later milestones share it without being passed
 * anything. The connection string comes from the validated configuration (TD-046) and is never
 * written to a log: events name only the database and the failure.
 *
 * Index readiness (TD-033, as amended in M4.1): after the connection opens, `connect` builds the
 * indexes of every model registered at that moment and waits for them. Uniqueness is enforced by
 * those indexes, so the server does not accept a request before they exist, and it refuses to
 * start if one cannot be built, for example a unique index over data that already holds
 * duplicates. Models register when their files are imported, which happens before the startup
 * hooks run.
 *
 * Connection events after a successful start are logged so an outage and its recovery can be read
 * in the log. They stop when the connection is closed on purpose.
 */
export function createDatabase(options: DatabaseOptions): Database {
  const {
    url,
    logger,
    closeTimeoutMs = DEFAULT_CLOSE_TIMEOUT_MS,
    serverSelectionTimeoutMs = DEFAULT_SERVER_SELECTION_TIMEOUT_MS,
  } = options;
  const { connection } = mongoose;

  const listeners = {
    disconnected: () => logger.warn('database_disconnected'),
    reconnected: () => logger.info('database_reconnected'),
    error: (error: unknown) =>
      logger.error('database_connection_error', { error: describeError(error) }),
  };

  const watch = (): void => {
    for (const [event, listener] of Object.entries(listeners)) connection.on(event, listener);
  };

  const unwatch = (): void => {
    for (const [event, listener] of Object.entries(listeners)) connection.off(event, listener);
  };

  const buildIndexes = async (): Promise<void> => {
    const names = mongoose.modelNames();
    const outcomes = await Promise.allSettled(names.map((name) => mongoose.model(name).init()));

    const failed: string[] = [];
    outcomes.forEach((outcome, position) => {
      if (outcome.status === 'fulfilled') return;
      const model = names[position] ?? 'unknown';
      failed.push(model);
      logger.error('database_index_failed', { model, error: describeIndexFailure(outcome.reason) });
    });

    if (failed.length > 0) throw new DatabaseIndexError(failed);
    logger.info('database_indexes_ready', { models: names.length });
  };

  return {
    async connect() {
      logger.info('database_connecting');
      applyMongooseConventions();

      try {
        await mongoose.connect(url, {
          serverSelectionTimeoutMS: serverSelectionTimeoutMs,
          connectTimeoutMS: CONNECT_TIMEOUT_MS,
          socketTimeoutMS: SOCKET_TIMEOUT_MS,
          maxPoolSize: MAX_POOL_SIZE,
        });
      } catch (error) {
        logger.error('database_connection_failed', { error: describeError(error) });
        throw new DatabaseConnectionError(error);
      }

      watch();
      logger.info('database_connected', { database: connection.name });
      await buildIndexes();
    },

    async disconnect() {
      unwatch();
      if (connection.readyState === DISCONNECTED) return;

      logger.info('database_closing');
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), closeTimeoutMs);
      });
      const closing = mongoose.disconnect().then(() => 'closed' as const);

      try {
        if ((await Promise.race([closing, timeout])) === 'timeout') {
          logger.warn('database_close_timeout', { timeoutMs: closeTimeoutMs });
          await connection.close(true);
        }
      } finally {
        clearTimeout(timer);
      }
      logger.info('database_closed');
    },
  };
}
