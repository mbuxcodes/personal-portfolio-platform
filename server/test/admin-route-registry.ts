import type { Express } from 'express';
import { requestWith, type HttpMethod } from './write-request.js';

/**
 * The route registry of the admin protection test (M5.3). It reads the router tree of a built
 * application, finds every route whose full address is under the admin group, and sends each one a
 * request with no session.
 *
 * It reads Express 5's router internals (the `router` package): a layer's `rawPath`, a route's
 * `path` and `methods`, and a router's `stack`. They are not documented API, so this file is the one
 * place that depends on them, and `admin-route-registry.test.ts` pins that it still finds what it
 * must. It never skips what it cannot read: an address form it does not understand throws, so a
 * route can never be left untested because of how it was written.
 */

export interface RegisteredRoute {
  /** The full address with every parameter replaced by a sample value, such as `/api/v1/admin/a/x`. */
  path: string;
  /** The address as it was written, such as `/api/v1/admin/a/:id`. */
  pattern: string;
  /** The methods the route answers. A handler that answers every method lists the usual five. */
  methods: readonly string[];
  /** `route` for a route, `mounted` for a handler or router mounted at an address. */
  kind: 'route' | 'mounted';
}

interface LayerLike {
  rawPath?: unknown;
  route?: { path?: unknown; methods?: Record<string, unknown> };
  handle?: { stack?: readonly LayerLike[] };
}

const EVERY_METHOD = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
const SAMPLE_VALUE = 'x';

/** The address forms this file understands: literal segments and `:name` parameters. */
function toSamplePath(pattern: string): string {
  if (/[*{}()?+\\[\]]/.test(pattern.replace(/:[A-Za-z_][A-Za-z0-9_]*/g, ''))) {
    throw new Error(`The route registry cannot read the address "${pattern}".`);
  }
  return pattern.replace(/:[A-Za-z_][A-Za-z0-9_]*/g, SAMPLE_VALUE);
}

function patternOf(raw: unknown, where: string): string {
  if (typeof raw !== 'string') {
    throw new Error(`The route registry cannot read a non-text address at ${where}.`);
  }
  return raw;
}

const join = (prefix: string, segment: string): string => {
  const joined = `${prefix}/${segment}`.replace(/\/+/g, '/');
  return joined.length > 1 ? joined.replace(/\/$/, '') : joined;
};

function methodsOf(route: NonNullable<LayerLike['route']>): string[] {
  const declared = route.methods ?? {};
  if (declared._all === true) return [...EVERY_METHOD];
  return Object.entries(declared)
    .filter(([, handled]) => handled === true)
    .map(([method]) => method.toUpperCase());
}

function walk(stack: readonly LayerLike[], prefix: string, found: RegisteredRoute[]): void {
  for (const layer of stack) {
    if (layer.route !== undefined) {
      const pattern = join(prefix, patternOf(layer.route.path, `a route under "${prefix}"`));
      found.push({
        path: toSamplePath(pattern),
        pattern,
        methods: methodsOf(layer.route),
        kind: 'route',
      });
      continue;
    }

    const mountedAt = patternOf(layer.rawPath, `a layer under "${prefix}"`);
    const children = layer.handle?.stack;
    const here = join(prefix, mountedAt);

    if (children !== undefined) {
      walk(children, here, found);
    } else if (mountedAt !== '/') {
      // A plain handler mounted at an address answers every method under it.
      found.push({
        path: toSamplePath(here),
        pattern: here,
        methods: [...EVERY_METHOD],
        kind: 'mounted',
      });
    }
  }
}

/** Every route and mounted handler of the application, with its full address. */
export function listRegisteredRoutes(app: Express): RegisteredRoute[] {
  const stack = (app as unknown as { router?: { stack?: readonly LayerLike[] } }).router?.stack;
  if (stack === undefined)
    throw new Error('The route registry cannot find the application router.');

  const found: RegisteredRoute[] = [];
  walk(stack, '', found);
  return found;
}

/**
 * The routes whose full address is under `adminPath`. The comparison ignores letter case, because
 * routing does, so `/API/V1/ADMIN/x` is the same route. A route registered under the admin address
 * through the wrong group is found here like any other: only the full address counts.
 */
export function listAdminRoutes(app: Express, adminPath: string): RegisteredRoute[] {
  const prefix = adminPath.toLowerCase();
  return listRegisteredRoutes(app).filter(({ pattern }) => {
    const address = pattern.toLowerCase();
    return address === prefix || address.startsWith(`${prefix}/`);
  });
}

export interface UnprotectedFinding {
  method: string;
  path: string;
  status: number;
  code: string | undefined;
}

/**
 * Sends every method of every admin route a request with no credentials, and returns the ones that
 * were not refused with `401 UNAUTHENTICATED`. An empty list is a pass. Each request states the
 * site's own origin, so the session check is the only thing that can refuse it.
 */
export async function findUnprotectedAdminRoutes(
  app: Express,
  options: { adminPath: string; origin: string },
): Promise<UnprotectedFinding[]> {
  const unprotected: UnprotectedFinding[] = [];

  for (const route of listAdminRoutes(app, options.adminPath)) {
    for (const method of route.methods) {
      const response = await requestWith(app, method.toLowerCase() as HttpMethod, route.path).set(
        'Origin',
        options.origin,
      );
      const body = response.body as { error?: { code?: string } };
      if (response.status !== 401 || body.error?.code !== 'UNAUTHENTICATED') {
        unprotected.push({
          method,
          path: route.path,
          status: response.status,
          code: body.error?.code,
        });
      }
    }
  }
  return unprotected;
}
