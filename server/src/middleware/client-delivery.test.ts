import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasClientBuild } from './client-delivery.js';
import { createPipelineApp } from '../../test/pipeline-app.js';
import { requestWith } from '../../test/write-request.js';

const SHELL_MARKER = '<div id="root">client shell</div>';
const SHELL = `<!doctype html><html><head><title>Test</title></head><body>${SHELL_MARKER}</body></html>`;
const ONE_YEAR_IMMUTABLE = 'public, max-age=31536000, immutable';

let buildDirectory: string;

beforeAll(() => {
  // A small client build, shaped like the real one: a shell, fingerprinted files in `assets/`,
  // and a file that comes straight from the client's public folder.
  buildDirectory = mkdtempSync(path.join(tmpdir(), 'client-build-'));
  mkdirSync(path.join(buildDirectory, 'assets'));
  mkdirSync(path.join(buildDirectory, 'licenses'));
  writeFileSync(path.join(buildDirectory, 'index.html'), SHELL);
  writeFileSync(path.join(buildDirectory, 'assets', 'index-AbCd1234.js'), 'console.log(1);');
  writeFileSync(path.join(buildDirectory, 'assets', 'index-Zy9_xW-8.css'), 'body{margin:0}');
  writeFileSync(path.join(buildDirectory, 'assets', 'inter-latin-wght-normal-B9CIFXIH.woff2'), 'f');
  writeFileSync(path.join(buildDirectory, 'assets', 'unhashed.js'), 'console.log(2);');
  writeFileSync(path.join(buildDirectory, 'licenses', 'inter.txt'), 'licence text');
});

afterAll(() => {
  rmSync(buildDirectory, { recursive: true, force: true });
});

function clientApp() {
  return createPipelineApp({ clientBuildDirectory: buildDirectory }).app;
}

describe('hasClientBuild', () => {
  it('is true for a folder that holds the shell, and false for one that does not', () => {
    expect(hasClientBuild(buildDirectory)).toBe(true);
    expect(hasClientBuild(path.join(buildDirectory, 'assets'))).toBe(false);
    expect(hasClientBuild(path.join(buildDirectory, 'missing'))).toBe(false);
  });
});

describe('client files and their cache rules (TD-037)', () => {
  it.each([
    '/assets/index-AbCd1234.js',
    '/assets/index-Zy9_xW-8.css',
    '/assets/inter-latin-wght-normal-B9CIFXIH.woff2',
  ])('%s is cached for a year and never revalidated', async (file) => {
    const response = await request(clientApp()).get(file).expect(200);

    expect(response.headers['cache-control']).toBe(ONE_YEAR_IMMUTABLE);
  });

  it('serves the content of the file with its own type', async () => {
    const response = await request(clientApp()).get('/assets/index-AbCd1234.js').expect(200);

    expect(response.headers['content-type']).toMatch(/javascript/);
    expect(response.text).toBe('console.log(1);');
  });

  it('does not cache for a year a file in assets/ whose name has no content hash', async () => {
    const response = await request(clientApp()).get('/assets/unhashed.js').expect(200);

    expect(response.headers['cache-control']).toBe('no-cache');
  });

  it('revalidates a file from outside assets/', async () => {
    const response = await request(clientApp()).get('/licenses/inter.txt').expect(200);

    expect(response.headers['cache-control']).toBe('no-cache');
  });

  it('answers a repeated request for a fingerprinted file with 304 when the validator matches', async () => {
    const app = clientApp();
    const first = await request(app).get('/assets/index-AbCd1234.js').expect(200);

    await request(app)
      .get('/assets/index-AbCd1234.js')
      .set('If-None-Match', first.headers['etag'] ?? '')
      .expect(304);
  });

  it('never gives a missing file a long cache or the shell', async () => {
    const response = await request(clientApp()).get('/assets/missing-AbCd1234.js');

    expect(response.status).toBe(404);
    expect(response.headers['content-type']).toMatch(/json/);
    expect(response.headers['cache-control'] ?? '').not.toMatch(/immutable|max-age=31536000/);
    expect(response.text).not.toContain(SHELL_MARKER);
  });
});

describe('the page shell is always revalidated (TD-037)', () => {
  it('serves the shell at / with no-cache', async () => {
    const response = await request(clientApp()).get('/').expect(200);

    expect(response.headers['content-type']).toMatch(/html/);
    expect(response.headers['cache-control']).toBe('no-cache');
    expect(response.text).toContain(SHELL_MARKER);
  });

  it('carries a validator, so an unchanged shell is answered with 304 and no body', async () => {
    const app = clientApp();
    const first = await request(app).get('/').expect(200);
    const etag = first.headers['etag'];
    expect(etag).toBeTruthy();

    const second = await request(app)
      .get('/')
      .set('If-None-Match', etag ?? '')
      .expect(304);

    expect(second.text).toBe('');
    expect(second.headers['cache-control']).toBe('no-cache');
  });

  it('is never given the one-year rule, whatever address asked for it', async () => {
    const app = clientApp();

    for (const path of ['/', '/about', '/projects/my-project', '/admin/sign-in', '/nowhere']) {
      const response = await request(app).get(path);
      expect(response.headers['cache-control']).toBe('no-cache');
    }
  });

  it('answers HEAD like GET, without a body', async () => {
    const response = await request(clientApp()).head('/about').expect(200);

    expect(response.headers['cache-control']).toBe('no-cache');
    expect(response.text).toBeUndefined();
  });

  it('keeps the security headers of the pipeline on the shell', async () => {
    const response = await request(clientApp()).get('/').expect(200);

    expect(response.headers['content-security-policy']).toContain("script-src 'self'");
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('the shell for the known addresses of the client', () => {
  it.each([
    '/',
    '/about',
    '/skills',
    '/experience',
    '/education',
    '/certifications',
    '/projects',
    '/projects/my-project',
    '/blog',
    '/blog/my-first-article',
    '/contact',
    '/about/',
    '/About',
  ])('%s answers 200 with the shell, and is kept out of indexing until launch', async (path) => {
    const response = await request(clientApp()).get(path).expect(200);

    expect(response.text).toContain(SHELL_MARKER);
    expect(response.headers['x-robots-tag']).toBe('noindex');
  });

  it.each(['/admin', '/admin/sign-in', '/admin/dashboard', '/admin/projects', '/admin/account'])(
    'the admin area %s answers 200 with the shell and noindex',
    async (path) => {
      const response = await request(clientApp()).get(path).expect(200);

      expect(response.text).toContain(SHELL_MARKER);
      expect(response.headers['x-robots-tag']).toBe('noindex');
    },
  );
});

describe('unknown addresses of the browser', () => {
  it.each(['/random-page', '/does-not-exist', '/about/team', '/projects/a/b', '/index'])(
    '%s answers 404 with the shell, so the client shows its not-found page',
    async (path) => {
      const response = await request(clientApp()).get(path);

      expect(response.status).toBe(404);
      expect(response.headers['content-type']).toMatch(/html/);
      expect(response.text).toContain(SHELL_MARKER);
      expect(response.headers['cache-control']).toBe('no-cache');
      expect(response.headers['x-robots-tag']).toBe('noindex');
    },
  );

  it.each(['/favicon.ico', '/robots.txt', '/about.html', '/index.html', '/INDEX.HTML'])(
    '%s asks for a file that is not served, so it gets the JSON 404 and not the shell',
    async (path) => {
      const response = await request(clientApp()).get(path);

      expect(response.status).toBe(404);
      expect(response.headers['content-type']).toMatch(/json/);
      expect(response.body.error.code).toBe('NOT_FOUND');
      expect(response.text).not.toContain(SHELL_MARKER);
    },
  );

  it.each(['post', 'put', 'patch', 'delete'] as const)(
    'a %s to a page address is not answered with the shell',
    async (method) => {
      const response = await requestWith(clientApp(), method, '/about').set(
        'Origin',
        'https://portfolio.example',
      );

      expect(response.status).toBe(404);
      expect(response.headers['content-type']).toMatch(/json/);
      expect(response.text).not.toContain(SHELL_MARKER);
    },
  );
});

describe('the API is never answered with the shell', () => {
  it.each([
    '/api/v1/random-page',
    '/api/v1/does-not-exist',
    '/api/v1',
    '/api/v1/',
    '/api',
    '/api/',
    '/api/v2/anything',
    '/api/v1/admin/unknown',
    '/api/v1/auth/unknown',
    '/API/V1/random-page',
    '/api/v1/projects/about',
  ])('%s answers the JSON 404', async (path) => {
    const response = await request(clientApp()).get(path);

    expect(response.status).toBe(404);
    expect(response.headers['content-type']).toMatch(/application\/json/);
    expect(response.body.error.code).toBe('NOT_FOUND');
    expect(response.text).not.toContain(SHELL_MARKER);
    expect(response.text).not.toMatch(/<html|<!doctype/i);
  });

  it('answers the JSON 404 for every method', async () => {
    const app = clientApp();

    for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
      const response = await requestWith(app, method, '/api/v1/random-page').set(
        'Origin',
        'https://portfolio.example',
      );
      expect(response.status).toBe(404);
      expect(response.headers['content-type']).toMatch(/json/);
    }
  });

  it('keeps the standard error shape, with the request identifier', async () => {
    const response = await request(clientApp()).get('/api/v1/random-page');

    expect(response.body).toEqual({
      error: { code: 'NOT_FOUND', message: expect.any(String), requestId: expect.any(String) },
    });
  });

  it('says noindex on the JSON 404', async () => {
    const response = await request(clientApp()).get('/api/v1/random-page');

    expect(response.headers['x-robots-tag']).toBe('noindex');
  });

  it('still answers a known API route, and a wrong method with 405, beside the client', async () => {
    const { app } = createPipelineApp({
      clientBuildDirectory: buildDirectory,
      registerRoutes: ({ publicRoutes }) => {
        publicRoutes.get('/probe', (_req, res) => void res.json({ ok: true }));
      },
    });

    await request(app).get('/api/v1/probe').expect(200, { ok: true });
    const wrongMethod = await request(app).post('/api/v1/probe').set('Origin', 'https://x.test');
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers['allow']).toBe('GET, HEAD');
  });
});

describe('one origin', () => {
  it('answers the shell and the API from the same application, with no cross-origin sharing', async () => {
    const { app } = createPipelineApp({
      clientBuildDirectory: buildDirectory,
      registerRoutes: ({ publicRoutes }) => {
        publicRoutes.get('/probe', (_req, res) => void res.json({ ok: true }));
      },
    });

    const page = await request(app).get('/').expect(200);
    const api = await request(app).get('/api/v1/probe').expect(200);

    for (const response of [page, api]) {
      expect(Object.keys(response.headers).some((name) => name.startsWith('access-control-'))).toBe(
        false,
      );
    }
  });

  it('is the API alone when no client build is given', async () => {
    const response = await request(createPipelineApp().app).get('/about');

    expect(response.status).toBe(404);
    expect(response.headers['content-type']).toMatch(/json/);
  });
});
