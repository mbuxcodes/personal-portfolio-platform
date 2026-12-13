# Personal Portfolio Platform

[![CI](https://github.com/mbuxcodes/personal-portfolio-platform/actions/workflows/ci.yml/badge.svg)](https://github.com/mbuxcodes/personal-portfolio-platform/actions/workflows/ci.yml)

Production-level full stack personal portfolio platform.

## Status

Currently under development. Phase 1 (Project Foundation) is in progress; see [`docs/IMPLEMENTATION_ROADMAP.md`](docs/IMPLEMENTATION_ROADMAP.md).

## Documentation

All planning and architecture documents are inside the [`docs`](docs/README.md) folder. Start with the [documentation index](docs/README.md).

## Prerequisites

- Node.js 24 (Active LTS). The version is pinned in [`.nvmrc`](.nvmrc); with nvm, run `nvm use`.
- npm (installed with Node.js).
- Git.

## Repository layout

| Folder    | Purpose                                                  |
| --------- | -------------------------------------------------------- |
| `client/` | React, TypeScript, and Vite application                  |
| `server/` | Express 5 and TypeScript application                     |
| `docs/`   | Planning and architecture documents                      |
| `.husky/` | Git hooks: format and lint on commit, type check on push |

The repository root, `client/`, and `server/` each have their own `package.json` and lockfile. The root holds only repository tooling (Prettier, Husky, lint-staged). The concrete folder layout of each area is TD-049 in [`docs/TECHNICAL_DECISIONS.md`](docs/TECHNICAL_DECISIONS.md).

## Set up

Install all three from their lockfiles. Install the root first, because it installs the Git hooks.

```bash
npm ci
npm --prefix client ci
npm --prefix server ci
```

## Common commands

From the repository root:

| Command                | Purpose                                         |
| ---------------------- | ----------------------------------------------- |
| `npm run format`       | Format every file with Prettier                 |
| `npm run format:check` | Check formatting without changing files         |
| `npm run lint`         | Lint both areas, including layer-boundary rules |
| `npm run type-check`   | Run the strict TypeScript check in both areas   |
| `npm test`             | Run the tests in both areas                     |

Each area also has its own `lint`, `format:check`, `type-check`, and `test` scripts, plus `test:coverage` and `lint:fix`.

## Run the client

```bash
cd client
npm run dev
```

| Command           | Purpose                                                    |
| ----------------- | ---------------------------------------------------------- |
| `npm run dev`     | Start the development server (http://localhost:5173)       |
| `npm run build`   | Type check and produce the production build in `dist/`     |
| `npm run preview` | Serve the production build locally (http://localhost:4173) |

The development server sends every `/api` request to the server on `http://localhost:5000` (set `API_PROXY_TARGET` to change it), so the browser sees one address, as it will in production. Run the server too, with `SITE_URL=http://localhost:5173` in `server/.env`, to use the admin area at `/admin`.

Imports from `client/src` use the `@/` alias, for example `@/shared-ui/button`. The client environment template is [`client/.env.example`](client/.env.example). It lists public build-time values only and currently defines none.

## Run the server

```bash
cd server
npm run dev
```

| Command         | Purpose                                                                   |
| --------------- | ------------------------------------------------------------------------- |
| `npm run dev`   | Start with automatic restart on source changes                            |
| `npm run build` | Compile TypeScript to `dist/`                                             |
| `npm start`     | Run the compiled server (`node dist/index.js`); run `npm run build` first |

The server listens on the port in the `PORT` environment variable, and on 5000 when it is not set. For example:

```bash
PORT=5055 npm start
```

Imports across server folders use Node subpath imports, for example `#utils/greet`. The server environment template is [`server/.env.example`](server/.env.example). It lists names only, and real `.env` files are git-ignored.

No routes exist yet, so every path returns Express's default 404 response.

### Serving the client from the server

The server also delivers the built client (M6.2), so the page, the client files, and `/api/v1` all come from one origin, as they will in production. Build the client, build the server, and start it from the repository root:

```bash
npm --prefix client run build
npm --prefix server run build
npm --prefix server start
```

The server finds the build at `client/dist`. In production it refuses to start without it (`client_build_missing`). In development a missing build only turns client delivery off, because the Vite server delivers the client there (see "Run the client").

| Request                                                            | Answer                                                            |
| ------------------------------------------------------------------ | ----------------------------------------------------------------- |
| `/assets/<name>-<hash>.<ext>` (fingerprinted)                      | `Cache-Control: public, max-age=31536000, immutable`              |
| `/` and every public page address of the route table               | the page shell, `200`, `Cache-Control: no-cache`                  |
| `/admin` and everything under it                                   | the page shell, `200`, `no-cache`, `X-Robots-Tag: noindex`        |
| Any other browser address (`/does-not-exist`)                      | the page shell with `404`, so the client shows its not-found page |
| An address with a file extension that is not in the build          | the JSON `404`, never the shell                                   |
| Anything under `/api` that no route handles                        | the standard JSON `404` (or `405`), never the shell               |
| Every `/api` response                                              | `X-Robots-Tag: noindex`                                           |
| Every `/api/v1/auth` and `/api/v1/admin` response, errors included | `Cache-Control: no-store`                                         |

The server keeps its own list of the public page addresses in `server/src/middleware/client-routes.ts`. It mirrors `client/src/routing/public-route-table.ts`, and the two change together (TD-036, risk C-16).

`NODE_ENV=production` redirects plain `http` to `https` and trusts only the forwarded protocol of the hosting platform (TD-027), so a production run on `http://localhost` is redirected. To try production mode locally, set `TRUST_PROXY_HOPS=1` and send `X-Forwarded-Proto: https` with each request (`curl -H 'X-Forwarded-Proto: https' ...`). For the browser on `http://localhost`, run the compiled server with `NODE_ENV=development` instead (Chrome, Edge, or Firefox; see "Session cookies in local development").

### Database

The server connects to MongoDB through Mongoose at startup. It refuses to start, without logging the connection string or its credentials, when the database cannot be reached or an index cannot be built. It closes the connection during graceful shutdown. `DATABASE_URL` in `server/.env` holds the connection string.

#### Development database with a least-privilege account (SA-3)

The application needs one account that can read and write one database. The built-in `readWrite` role on the development database does that, including creating collections and indexes, and nothing administrative. These steps use a local MongoDB 8.0 Community Server that you install yourself, with access control on, so the account's limits are real.

1. Create a data folder outside the repository and start the server without access control, only for the next step:

   ```sh
   mkdir -p ~/mongodb/portfolio-dev
   mongod --dbpath ~/mongodb/portfolio-dev --bind_ip 127.0.0.1 --port 27017
   ```

2. In a second terminal, create the account. `passwordPrompt()` keeps the password out of the shell history:

   ```sh
   mongosh
   ```

   ```js
   use portfolio_development
   db.createUser({
     user: 'portfolio_app',
     pwd: passwordPrompt(),
     roles: [{ role: 'readWrite', db: 'portfolio_development' }],
   })
   ```

3. Stop `mongod` with Ctrl+C and start it again with access control:

   ```sh
   mongod --dbpath ~/mongodb/portfolio-dev --bind_ip 127.0.0.1 --port 27017 --auth
   ```

4. Check the limits. The first command should succeed. The second should fail with an authorization error:

   ```sh
   mongosh "mongodb://portfolio_app@127.0.0.1:27017/portfolio_development?authSource=portfolio_development" --eval "db.runCommand({ ping: 1 })"
   mongosh "mongodb://portfolio_app@127.0.0.1:27017/portfolio_development?authSource=portfolio_development" --eval "db.getSiblingDB('admin').runCommand({ listDatabases: 1 })"
   ```

5. Set `DATABASE_URL` in `server/.env` to `mongodb://portfolio_app:<password>@127.0.0.1:27017/portfolio_development?authSource=portfolio_development`. Percent-encode any special character in the password.

On Atlas, create the database user with the same `readWrite` role scoped to the one database, and never use an administrator account for the application. Docker is not used until Phase 6.

### Operations tool

There is no registration and no setup page, so the owner account and the site settings are created by a command-line tool that you run yourself, in a terminal, where the server's configuration is available. It is not part of the product: it opens no network port and adds no endpoint. It uses the same configuration, logging, and database layer as the server (TD-034, M4.4).

**Required environment.** The same `server/.env` as the server, with a `DATABASE_URL` that points at the database to change. The tool refuses to run, naming the variables at fault and no values, when the configuration is not valid. It needs an interactive terminal: a password cannot be hidden when the input comes from a pipe or a file, so that input is refused.

```bash
cd server
npm run ops -- create-owner     # create the owner account and the settings, once
npm run ops -- reset-password   # replace the owner's password
npm run ops -- help             # show the usage
```

The `--` is needed so that npm passes the command to the tool. After `npm run build`, `npm run ops:start -- <command>` runs the compiled tool (`node dist/ops.js`) without the TypeScript runner, which is how it runs where only the build is installed.

**`create-owner`** first checks that neither a User nor a Setting exists, and refuses, changing nothing, when either does. It then asks for:

| Prompt       | Notes                                                                  |
| ------------ | ---------------------------------------------------------------------- |
| `Email`      | The sign-in identifier. A valid address, compared without letter case. |
| `Password`   | At least 12 characters. Typed twice. Nothing is shown while you type.  |
| `Owner name` | Required, at most 100 characters.                                      |
| `Headline`   | Required, at most 150 characters.                                      |

Every answer is checked before anything is written, so a mistake in one of them never leaves half an account behind. The password is stored only as an Argon2id hash.

**`reset-password`** asks for the new password twice, without showing it, and then stores it, clears the failed sign-in count, removes any block, and moves the session validity moment forward, so every session that began before the reset ends. It refuses a password that breaks the policy or equals the current one, and it fails clearly when no owner exists.

**Passwords are never accepted as arguments**, because an argument reaches the shell history and the process list. Any argument after the command name is refused, and the refusal does not repeat it. Do not type a password in a shell command in any form, and do not pipe one in.

Each success writes an audit event to the log (`owner_created`, `password_reset`) with its time and source (`operations_tool`), and never a password, a hash, or an email address. Log entries go to the error stream, and messages for you go to the output stream.

| Exit code | Meaning                                                                               |
| --------- | ------------------------------------------------------------------------------------- |
| 0         | The command did what it was asked                                                     |
| 1         | An unexpected failure. The log has the details                                        |
| 2         | Wrong command line: no command, an unknown command, or any extra argument             |
| 3         | The configuration is missing or invalid. The message names the variables              |
| 4         | The database could not be reached, or its indexes could not be built                  |
| 5         | What was typed breaks a rule: the email, the password, the name, or the headline      |
| 6         | `create-owner` found a User or a Setting. Nothing was changed                         |
| 7         | `reset-password` found no owner. Nothing was changed                                  |
| 8         | The prompt was cancelled (Ctrl+C, or Ctrl+D on an empty line). Nothing was changed    |
| 9         | The input is not a terminal, so a password cannot be read safely. Nothing was changed |

If a reset reports that the password was changed but ending the sessions did not finish (exit code 1), run `reset-password` again with a different password. Use against a production database, and the check that the tool runs on the production host, belong to the [deployment runbook](docs/DEPLOYMENT_RUNBOOK.md) (M6.4).

#### Tests

Tests do not use the development database. They start a real MongoDB server on a free port, with the storage engine Atlas uses, and remove it afterwards. The server version is `config.mongodbMemoryServer.version` in `server/package.json`, and the production cluster must run the same major version, so confirm it when the Atlas tier is chosen (TD-041). The install step and the first test run download the server files, so they need network access. Each test file that uses the database runs in its own process, because the library's connection is process-wide.

### Browser tests

The browser tests (Playwright, M5.5) run the real application in Chromium: a real MongoDB server on a free port, the owner account made by the operations tool, the real server, and the client through the Vite proxy. Nothing is mocked. They do not use your development database or your `server/.env`.

```bash
cd client
npx playwright install chromium   # once
npm run test:e2e
```

The first run downloads the database binary like the server tests do. The tests use ports 5100 (server) and 5174 (client), and a browser sandbox that cannot reach those ports will fail to start.

### Session cookies in local development

The session cookies (`access_credential` and `renewal_credential`, M5.1) always carry `HttpOnly`, `Secure`, and `SameSite=Strict`, in every environment. `Secure` is not a setting, so a development configuration cannot reach production by mistake. The server sends the flag even over plain `http://localhost`. What happens next depends on the browser, and this is what was checked (December 2026):

| Check                                                                                                                  | Result                                                                        | How it was verified                                                                                                        |
| ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| The server sends `Secure` on a plain `http://` response                                                                | Yes, on both cookies, set and cleared                                         | Automated test, and the raw headers read with `curl` over http                                                             |
| `curl` 8.5 stores and returns the cookie for `http://localhost` and `http://127.0.0.1`                                 | Yes. The access cookie came back on `/api/v1/...`. The renewal cookie did not | Run by hand against a throwaway Express server that used the helpers                                                       |
| Chrome and Firefox accept and send a `Secure` cookie from `http://localhost`                                           | Yes: Chrome 89 and later, Firefox 75 and later                                | Chromium: run by the browser test (M5.5), which signs in and checks both cookies. Firefox: documented by MDN, not run here |
| Safari accepts a `Secure` cookie from `http://localhost`                                                               | **No.** The header is ignored with no error, so sign-in appears not to stick  | Reported in WebKit bug 232088 (open). Not run in Safari here                                                               |
| A `Secure` cookie from `http://` on any other host, such as a phone on `http://192.168.x.x:5000` or a custom host name | Not stored by any browser                                                     | MDN: insecure sites cannot set `Secure` cookies (Chrome 52, Firefox 52)                                                    |

What to do:

- Use Chrome, Edge, or Firefox on `http://localhost` for the admin area. Nothing needs changing.
- Safari, or a device on another address, needs `https`. A local certificate (for example from `mkcert`) in front of the dev server works. Do not remove the `Secure` flag from the code to make Safari work: no code path exists for that, by design.
- Cookies are not tied to a port, so a client on `localhost:5173` and a server on `localhost:5000` are the same site and the strict same-site rule does not block them.
- The renewal cookie is sent only to `/api/v1/auth/refresh`, so it never appears on other requests. That is expected, not a fault.

## Git hooks

`npm ci` at the root installs two hooks. On commit, staged files are formatted and linted, and a lint error or a layer-boundary violation blocks the commit. On push, the type check runs in both areas. See [`docs/COMMIT_CONVENTIONS.md`](docs/COMMIT_CONVENTIONS.md).

## Continuous integration

`.github/workflows/ci.yml` runs on every pull request to `main` and on every push to `main`. It only checks: it deploys nothing, and it uses no secret and no token beyond read access to the repository (deployment is M6.4).

| Job (check name)        | What it runs, in order                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------- |
| `Client checks`         | `lint`, `format:check`, `type-check`, `test`, `build` in `client/`                             |
| `Server checks`         | `lint`, `format:check`, `type-check`, `test`, `build` in `server/`, with a real MongoDB server |
| `Dependency advisories` | `npm audit` for the three lockfiles, reported in the job log and summary (see below)           |

How it matches local work:

- The steps are the scripts you run locally. Nothing is skipped, retried, or allowed to fail.
- Node comes from `.nvmrc`. Dependencies are installed with `npm ci` from the lockfiles. The root install comes first because Prettier lives at the root and the `format:check` scripts of both areas use it.
- Only npm's download cache is stored, keyed by the lockfiles. `node_modules` is never cached.
- The server tests start their own MongoDB server through `mongodb-memory-server`, exactly as they do locally, so the workflow has no database service. The downloaded server files are cached by the version in `config.mongodbMemoryServer.version`, so a change of that version changes the cache key.
- The browser tests (`npm run test:e2e`) are not part of M6.1 and do not run in CI.

### Required status checks (set in GitHub, not in code)

Branch protection is a repository setting, so it cannot be committed. After the workflow has run once (a check is offered only after it has reported), open **Settings, Branches** (or **Rules, Rulesets**) and add a rule for `main` that:

1. Requires a pull request before merging, with no direct pushes.
2. Requires status checks to pass before merging, and requires branches to be up to date.
3. Marks **`Client checks`** and **`Server checks`** as required.
4. Blocks force pushes and requires linear history, as the roadmap's branching strategy states.

`Dependency advisories` is deliberately not required: see below.

The active `main` ruleset currently requires `Client checks` and `Server checks`, and requires branches to be up to date before merging. `Dependency advisories` remains report-only.

### Dependency advisories

The `Dependency advisories` job runs `npm audit --package-lock-only` in the repository root, `client/`, and `server/` (TD-038). It reads the lockfiles and asks the npm registry for known advisories, so it needs no install and no secret. The full report is in the job log and in the run summary, and a warning appears on the run when anything is found.

It reports and does not block. The registry's advisory data changes without any change to this repository, so a blocking check would make unrelated pull requests fail on the day an advisory is published. Review the report when it changes, and decide each finding as a dependency update under TD-038. To make it block, run `npm audit --package-lock-only --omit=dev --audit-level=high` in the job and let its exit code fail the step, then require the job.

## Commit conventions

See [`docs/COMMIT_CONVENTIONS.md`](docs/COMMIT_CONVENTIONS.md). Naming rules are in [`docs/NAMING_CONVENTIONS.md`](docs/NAMING_CONVENTIONS.md).

## License

All Rights Reserved. See [`LICENSE`](LICENSE).
