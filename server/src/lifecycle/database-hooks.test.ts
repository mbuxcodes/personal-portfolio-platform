import { EventEmitter } from 'node:events';
import type { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerDatabaseHooks } from '#lifecycle/database-hooks';
import { createHookRegistry } from '#lifecycle/hook-registry';
import { startServer, type RunningServer } from '../start-server.js';
import {
  SERVER_START_TIMEOUT_MS,
  startTestServer,
  testDatabaseUrl,
} from '../../test/database-harness.js';
import { createDeferred } from '../../test/deferred.js';
import { createManualTimers } from '../../test/manual-timers.js';
import { createMemoryLogger } from '../../test/memory-logger.js';
import { createTestPipelineConfig } from '../../test/pipeline-config.js';
import { allowAnySession } from '../../test/session-guards.js';

const running: RunningServer[] = [];

afterEach(() => {
  for (const { server } of running.splice(0)) {
    server.closeAllConnections();
    if (server.listening) server.close();
  }
});

function setup(url: string, options: { serverSelectionTimeoutMs?: number } = {}) {
  const fakeProcess = new EventEmitter();
  const { logger, events, output } = createMemoryLogger({ secrets: [url] });
  const hooks = createHookRegistry(logger);
  const manual = createManualTimers();
  const exited = createDeferred<number>();
  const exit = vi.fn((code: number) => exited.resolve(code));

  registerDatabaseHooks({
    hooks,
    logger,
    url,
    serverSelectionTimeoutMs: options.serverSelectionTimeoutMs,
  });

  const start = async () => {
    const result = await startServer({
      runtime: {
        environment: 'test',
        port: 0,
        trustProxyHops: 0,
        shutdownTimeoutMs: 10_000,
        logLevel: 'info',
      },
      pipeline: createTestPipelineConfig(),
      sessionGuard: allowAnySession,
      hooks,
      logger,
      process: fakeProcess,
      exit,
      timers: manual.timers,
    });
    running.push(result);
    return result;
  };

  return { fakeProcess, hooks, events, output, exited, exit, start };
}

describe('database startup', () => {
  const PASSWORD = 'SENTINEL-db-password';
  // Nothing listens on port 1, so the connection is refused.
  const unreachableUrl = `mongodb://portfolio_app:${PASSWORD}@127.0.0.1:1/portfolio`;

  it('refuses to start when the database cannot be reached', async () => {
    const { start, exited, exit, events } = setup(unreachableUrl, {
      serverSelectionTimeoutMs: 500,
    });

    const { server, isListening } = await start();

    expect(isListening).toBe(false);
    expect(server.listening).toBe(false);
    expect(await exited.promise).toBe(1);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
    expect(events()).toEqual(
      expect.arrayContaining([
        'database_connecting',
        'database_connection_failed',
        'startup_hook_failed',
        'startup_failed',
      ]),
    );
    expect(events()).not.toContain('database_connected');
    expect(events()).not.toContain('server_listening');
  });

  it('says so in the log without any credential', async () => {
    const { start, exited, output } = setup(unreachableUrl, { serverSelectionTimeoutMs: 500 });

    await start();
    await exited.promise;

    expect(output()).toContain('The database could not be reached');
    expect(output()).not.toContain(PASSWORD);
    expect(output()).not.toContain(unreachableUrl);
    expect(output()).not.toContain('portfolio_app');
  });

  it('closes nothing and fails nothing at shutdown when the connection never opened', async () => {
    const { start, exited, events } = setup(unreachableUrl, { serverSelectionTimeoutMs: 500 });

    await start();
    await exited.promise;

    expect(events()).not.toContain('database_closing');
    expect(events()).not.toContain('shutdown_hook_failed');
    expect(mongoose.connection.readyState).toBe(0);
  });
});

describe('database shutdown', () => {
  let mongod: MongoMemoryServer;

  beforeAll(async () => {
    mongod = await startTestServer();
  }, SERVER_START_TIMEOUT_MS);

  afterAll(async () => {
    await mongod.stop();
  }, SERVER_START_TIMEOUT_MS);

  it('connects at startup and logs the connection without the connection string', async () => {
    const url = testDatabaseUrl(mongod);
    const { start, fakeProcess, exited, events, output } = setup(url);

    const { isListening } = await start();

    expect(isListening).toBe(true);
    expect(mongoose.connection.readyState).toBe(1);
    const startup = events().filter((event) =>
      ['database_connecting', 'database_connected', 'database_indexes_ready'].includes(event),
    );
    expect(startup).toEqual([
      'database_connecting',
      'database_connected',
      'database_indexes_ready',
    ]);
    expect(events().indexOf('database_indexes_ready')).toBeLessThan(
      events().indexOf('server_listening'),
    );
    expect(output()).not.toContain(url);

    fakeProcess.emit('SIGTERM');
    await exited.promise;
  });

  it('closes the connection gracefully, after the server stops accepting requests', async () => {
    const { start, fakeProcess, exited, exit, events } = setup(testDatabaseUrl(mongod));
    const { server } = await start();
    expect(mongoose.connection.readyState).toBe(1);

    fakeProcess.emit('SIGTERM');

    expect(await exited.promise).toBe(0);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
    expect(server.listening).toBe(false);
    expect(mongoose.connection.readyState).toBe(0);

    const logged = events();
    const order = [
      'shutdown_started',
      'database_closing',
      'database_closed',
      'shutdown_hook_completed',
      'shutdown_completed',
    ].map((event) => logged.indexOf(event));
    expect(order.every((position) => position >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('stays quiet about connection events after a deliberate close', async () => {
    const { start, fakeProcess, exited, events } = setup(testDatabaseUrl(mongod));
    await start();

    fakeProcess.emit('SIGTERM');
    await exited.promise;

    expect(events()).not.toContain('database_disconnected');
    expect(events()).not.toContain('database_connection_error');
  });
});
