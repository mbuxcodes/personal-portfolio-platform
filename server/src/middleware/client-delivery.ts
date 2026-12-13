import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { Router, type RequestHandler } from 'express';
import { isAtOrUnder } from '#utils/path-prefix';
import { classifyClientPath } from './client-routes.js';

/** One year, the longest a cache should keep a file whose name changes with its content (TD-037). */
const ONE_YEAR_SECONDS = 31_536_000;
export const FINGERPRINTED_FILE_CACHE_CONTROL = `public, max-age=${ONE_YEAR_SECONDS}, immutable`;
/** Kept, but checked with the server before each use. A cheap check when nothing changed (TD-037). */
export const REVALIDATE_CACHE_CONTROL = 'no-cache';

const SHELL_FILE = 'index.html';
/** The folder of the client build that holds the fingerprinted files (the Vite default). */
const ASSETS_FOLDER = 'assets';
/** The build names a file `<name>-<8 characters of its content hash>.<extension>`. */
const FINGERPRINT = /-[A-Za-z0-9_-]{8}\.[A-Za-z0-9]+$/;

export interface ClientDeliveryOptions {
  /** The absolute address of the client build folder: the one that holds `index.html`. */
  buildDirectory: string;
  /** The address space of the API (`/api`). Nothing under it is ever answered with the shell. */
  apiPath: string;
}

/** Whether the folder holds a built client. The server checks it before it starts to serve one. */
export function hasClientBuild(buildDirectory: string): boolean {
  return existsSync(path.join(buildDirectory, SHELL_FILE));
}

/** A file whose name carries its content hash, so its content can never change under that name. */
function isFingerprinted(buildDirectory: string, filePath: string): boolean {
  const relative = path.relative(buildDirectory, filePath).split(path.sep);
  return relative[0] === ASSETS_FOLDER && FINGERPRINT.test(relative.at(-1) ?? '');
}

/** An address whose last part has a file extension asks for a file, never for a page. */
function asksForFile(requestPath: string): boolean {
  return path.posix.extname(requestPath) !== '';
}

/**
 * Web Delivery of the built client (M6.2, TD-036, TD-037, ARCHITECTURE_DESIGN.md Section 17). Install
 * it after the API routes and before the unmatched-route answer, so one server answers both from one
 * origin. Three rules decide every request that reaches it:
 *
 * 1. **API addresses are never answered here.** Anything under the API address space, and any method
 *    other than GET or HEAD, leaves this router untouched. The request then reaches the standard
 *    JSON 404 or 405, so a mistyped API address can never turn into a page that looks like success.
 * 2. **Client files** come from the build folder. A file in `assets/` with a content hash in its
 *    name is cached for a year and never revalidated. Every other file is revalidated on each use.
 * 3. **The page shell** is `index.html`, always revalidated (`no-cache`, with validators, so an
 *    unchanged shell is answered with 304). It is served only for the addresses that the client
 *    router knows: `200` for a public page (`PUBLIC_ROUTE_PATTERNS`) and for the admin area. Every
 *    shell answer carries `X-Robots-Tag: noindex` until the launch switch of M13.1 (N-11). Any other address gets the same shell with `404`, so the
 *    client shows its not-found page and crawlers and monitors see the correct status. An address
 *    that asks for a file (it has an extension) and is not in the build is never a page: it gets
 *    the JSON 404, so a missing script is not answered with HTML.
 *
 * The shell is never reachable at `/index.html`: it has one address per page.
 */
export function createClientDelivery({ buildDirectory, apiPath }: ClientDeliveryOptions): Router {
  const root = path.resolve(buildDirectory);
  const router = Router();

  const leave: RequestHandler = (_request, _response, next) => void next('router');

  router.use((request, response, next) => {
    const isReadOfClient =
      (request.method === 'GET' || request.method === 'HEAD') &&
      !isAtOrUnder(request.path, apiPath) &&
      request.path.toLowerCase() !== `/${SHELL_FILE}`;
    if (isReadOfClient) next();
    else leave(request, response, next);
  });

  router.use(
    express.static(root, {
      index: false,
      redirect: false,
      dotfiles: 'ignore',
      setHeaders: (response, filePath) => {
        response.setHeader(
          'Cache-Control',
          isFingerprinted(root, filePath)
            ? FINGERPRINTED_FILE_CACHE_CONTROL
            : REVALIDATE_CACHE_CONTROL,
        );
      },
    }),
  );

  router.use((request, response, next) => {
    const area = classifyClientPath(request.path);
    if (area === 'unknown' && asksForFile(request.path)) {
      next('router');
      return;
    }

    // Every page is kept out of search engines until launch (N-11, M6.4). The header is used and
    // not a `robots.txt` rule, because a crawler that is forbidden to fetch a page never sees its
    // `noindex`. M13.1 replaces this with the configuration switch (TD-051), on by default.
    response.setHeader('X-Robots-Tag', 'noindex');
    response.setHeader('Cache-Control', REVALIDATE_CACHE_CONTROL);
    response.status(area === 'unknown' ? 404 : 200);
    // `root` keeps the dotfile check to the part of the path below the build folder.
    response.sendFile(SHELL_FILE, { root, cacheControl: false, dotfiles: 'ignore' }, (error) => {
      if (error) next(error);
    });
  });

  return router;
}
