import { fileURLToPath } from 'node:url';
import { InvalidConfigurationError, loadConfig, type Config } from '#config/configuration';
import { registerDatabaseHooks } from '#lifecycle/database-hooks';
import { createHookRegistry } from '#lifecycle/hook-registry';
import { hasClientBuild } from '#middleware/client-delivery';
import { pipelineConfigOf } from '#middleware/pipeline';
import { createSessionGuard } from '#middleware/session-guard';
import { createAuthService } from '#modules/auth/auth.service';
import { createContentChangeTracker } from '#modules/settings/settings.change-tracking.service';
import { settingRepository } from '#modules/settings/settings.repository';
import { createSettingService } from '#modules/settings/settings.service';
import { skillRepository } from '#modules/skills/skills.repository';
import { createSkillService } from '#modules/skills/skills.service';
import { createUserService } from '#modules/users/users.service';
import { createAuditLog } from '#utils/audit-log';
import { createLogger } from '#utils/logger';
import { configureLogging } from './configure-logging.js';
import { registerAllRoutes } from './register-routes.js';
import { startServer } from './start-server.js';

// The process entry. This is the only file with side effects at import time.

const writeToStandardOutput = (line: string): void => {
  process.stdout.write(line);
};

// Leave only after everything logged so far has been written.
const exit = (code: number): void => {
  process.exitCode = code;
  process.stdout.write('', () => process.exit(code));
};

// The built client, next to the server in the repository: `client/dist`. This file is one level
// below `server/` both as source (`src/`) and as the compiled output (`dist/`), so the same
// address is right for `npm run dev` and `npm start`.
const clientBuildDirectory = fileURLToPath(new URL('../../client/dist/', import.meta.url));

let config: Config | undefined;
try {
  config = loadConfig();
} catch (error) {
  if (!(error instanceof InvalidConfigurationError)) throw error;
  // The configuration decides the log level, and it is not valid, so this entry uses the defaults.
  createLogger({ write: writeToStandardOutput }).fatal('invalid_configuration', {
    variables: error.variables,
  });
  exit(1);
}

// Production delivers the client (M6.2). Without its build the server would start and answer the
// API only, and every page address would fail, so it refuses to start instead.
if (config?.runtime.environment === 'production' && !hasClientBuild(clientBuildDirectory)) {
  createLogger({ write: writeToStandardOutput }).fatal('client_build_missing', {
    directory: clientBuildDirectory,
  });
  exit(1);
  config = undefined;
}

if (config) {
  const logger = await configureLogging({ config, write: writeToStandardOutput });
  const hooks = createHookRegistry(logger);

  // Development usually has no build: the Vite server delivers the client and sends `/api` here.
  const deliversClient = hasClientBuild(clientBuildDirectory);
  if (!deliversClient) logger.info('client_delivery_disabled', { reason: 'no client build found' });

  // The database connects at startup, and the server does not start without it.
  registerDatabaseHooks({
    hooks,
    logger,
    url: config.database.url,
    closeTimeoutMs: config.runtime.shutdownTimeoutMs,
  });

  // The sign-in service. Its stand-in password hash, which equalizes the time of an unknown email
  // (TD-026), is made before the server listens, so no request pays for it.
  const userService = createUserService({ auditLog: createAuditLog(logger) });
  await userService.prepareSignIn();
  const authService = createAuthService({ userService, session: config.session });

  // The Settings service, and the change tracker that every content service will share. The
  // tracker records an area's last change after a successful write and only logs a failure (ADR-24).
  const changeTracker = createContentChangeTracker({ store: settingRepository, logger });
  const settingService = createSettingService(settingRepository, changeTracker);
  const skillService = createSkillService(skillRepository, changeTracker);

  // Later milestones register their startup and shutdown hooks on `hooks` before the start,
  // using the validated `config`.
  await startServer({
    runtime: config.runtime,
    pipeline: pipelineConfigOf(config),
    hooks,
    logger,
    process,
    exit,
    // The admin group is created with this guard as its first layer (default deny).
    sessionGuard: createSessionGuard({ authService, logger }),
    registerRoutes: (groups, protections) =>
      registerAllRoutes(groups, protections, {
        authService,
        settingService,
        skillService,
        logger,
      }),
    clientBuildDirectory: deliversClient ? clientBuildDirectory : undefined,
  });
}
