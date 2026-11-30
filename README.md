# Personal Portfolio Platform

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

#### Tests

Tests do not use the development database. They start a real MongoDB server on a free port, with the storage engine Atlas uses, and remove it afterwards. The server version is `config.mongodbMemoryServer.version` in `server/package.json`, and the production cluster must run the same major version, so confirm it when the Atlas tier is chosen (TD-041). The install step and the first test run download the server files, so they need network access. Each test file that uses the database runs in its own process, because the library's connection is process-wide.

## Git hooks

`npm ci` at the root installs two hooks. On commit, staged files are formatted and linted, and a lint error or a layer-boundary violation blocks the commit. On push, the type check runs in both areas. See [`docs/COMMIT_CONVENTIONS.md`](docs/COMMIT_CONVENTIONS.md).

## Commit conventions

See [`docs/COMMIT_CONVENTIONS.md`](docs/COMMIT_CONVENTIONS.md). Naming rules are in [`docs/NAMING_CONVENTIONS.md`](docs/NAMING_CONVENTIONS.md).

## License

All Rights Reserved. See [`LICENSE`](LICENSE).
