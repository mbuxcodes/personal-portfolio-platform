import { createDatabase } from '#database/database-connection';
import type { HookRegistry } from '#lifecycle/hook-registry';
import type { Logger } from '#utils/logger';

export interface DatabaseHooksOptions {
  hooks: HookRegistry;
  logger: Logger;
  /** Secret: the connection string carries credentials. It comes from the validated settings. */
  url: string;
  /** How long closing the connection may take before it is forced. */
  closeTimeoutMs?: number;
  /** Replaceable so a test of an unreachable database does not wait for the full default. */
  serverSelectionTimeoutMs?: number;
}

/**
 * Connects the database as a startup hook and closes it in the shutdown hook (TD-047).
 *
 * Startup fails, and so the server never listens, when the database cannot be reached or an index
 * cannot be built. Shutdown hooks run after the server has stopped accepting requests and let
 * in-flight ones finish, and in the reverse order of registration, so register this before any
 * hook that needs the database to still be open. The close is bounded: past `closeTimeoutMs` the
 * connection is forced shut, so a stuck close cannot keep the process alive.
 */
export function registerDatabaseHooks(options: DatabaseHooksOptions): void {
  const { hooks, logger, url, closeTimeoutMs, serverSelectionTimeoutMs } = options;
  const database = createDatabase({ url, logger, closeTimeoutMs, serverSelectionTimeoutMs });

  hooks.onStartup('database', () => database.connect());
  hooks.onShutdown('database', () => database.disconnect());
}
