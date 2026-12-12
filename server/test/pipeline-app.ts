import { createApp, type AppOptions } from '../src/app.js';
import type { PipelineConfig } from '../src/middleware/pipeline.js';
import { createTestPipelineConfig } from './pipeline-config.js';
import { createMemoryLogger } from './memory-logger.js';
import { allowAnySession } from './session-guards.js';

export interface PipelineAppOptions {
  /** Overrides of the test pipeline configuration. */
  config?: Partial<PipelineConfig>;
  trustProxyHops?: number;
  /** The step 5 guard. Defaults to one that lets every request through (see `allowAnySession`). */
  sessionGuard?: AppOptions['sessionGuard'];
  registerRoutes?: AppOptions['registerRoutes'];
  /** The built client to deliver. Left out, the application is the API alone. */
  clientBuildDirectory?: AppOptions['clientBuildDirectory'];
}

/** An application with the full pipeline, a memory logger, and the test-only routes the test adds. */
export function createPipelineApp(options: PipelineAppOptions = {}) {
  const memory = createMemoryLogger();
  const app = createApp({
    logger: memory.logger,
    trustProxyHops: options.trustProxyHops ?? 0,
    pipeline: createTestPipelineConfig(options.config),
    sessionGuard: options.sessionGuard ?? allowAnySession,
    registerRoutes: options.registerRoutes,
    clientBuildDirectory: options.clientBuildDirectory,
  });
  return { app, ...memory };
}
