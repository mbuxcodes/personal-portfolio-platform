import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { runOperationsTool } from '../src/operations-tool.js';
import { createScriptedPrompter } from './scripted-prompter.js';

/*
 * The server side of the browser tests (M5.5). It starts what a browser test needs and nothing
 * else, all of it real:
 *
 * 1. a real MongoDB server on a free port, at the pinned version (the one the server tests use),
 *    holding a database that exists only for this run;
 * 2. the owner account, created by the real operations tool (M4.4) with the credentials the test
 *    names, so the test signs in exactly as the owner does;
 * 3. the real application, started by its own entry (`src/index.ts`), with a configuration made
 *    for this run: random signing secrets, and a site address that is the address the browser
 *    test opens.
 *
 * Nothing here is part of the product, and nothing of it is built or shipped. The process ends
 * with the browser tests: the application shuts down gracefully on the signal, and the database
 * stops with it.
 */

function requireVariable(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') {
    throw new Error(`${name} is required. The browser test configuration sets it.`);
  }
  return value;
}

const { config } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as { config: { mongodbMemoryServer: { version: string } } };

const ownerEmail = requireVariable('E2E_OWNER_EMAIL');
const ownerPassword = requireVariable('E2E_OWNER_PASSWORD');

const database = await MongoMemoryServer.create({
  binary: { version: config.mongodbMemoryServer.version },
  // A first start can be slow on a busy machine, and a browser test has no reason to give up early.
  instance: { storageEngine: 'wiredTiger', launchTimeout: 60_000 },
});

// The database goes down with this process, however the process ends.
const stopDatabase = () => {
  void database.stop();
};
process.once('exit', stopDatabase);

Object.assign(process.env, {
  NODE_ENV: 'development',
  PORT: requireVariable('E2E_SERVER_PORT'),
  LOG_LEVEL: 'warn',
  SITE_URL: requireVariable('E2E_SITE_URL'),
  DATABASE_URL: database.getUri('portfolio_e2e'),
  ACCESS_TOKEN_SECRET: randomBytes(32).toString('hex'),
  REFRESH_TOKEN_SECRET: randomBytes(32).toString('hex'),
  CLOUDINARY_CLOUD_NAME: 'e2e',
  CLOUDINARY_API_KEY: 'e2e',
  CLOUDINARY_API_SECRET: 'e2e',
  CLOUDINARY_FOLDER: 'e2e',
});

const exitCode = await runOperationsTool({
  argv: ['create-owner'],
  prompter: createScriptedPrompter([
    ownerEmail,
    ownerPassword,
    ownerPassword,
    'Browser Test Owner',
    'Created for the browser tests',
  ]),
  out: () => undefined,
  err: (text) => process.stderr.write(text),
});

if (exitCode !== 0) {
  throw new Error(`Creating the owner for the browser tests failed (exit code ${exitCode}).`);
}

// The real entry: it reads the configuration above, connects to the database, and listens.
await import('../src/index.js');
