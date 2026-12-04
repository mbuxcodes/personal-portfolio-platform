import cookieParser from 'cookie-parser';
import express, { type Request } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  ACCESS_COOKIE_NAME,
  ACCESS_COOKIE_PATH,
  RENEWAL_COOKIE_NAME,
  RENEWAL_COOKIE_PATH,
  clearAccessCookie,
  clearRenewalCookie,
  clearSessionCookies,
  readAccessCookie,
  readRenewalCookie,
  setAccessCookie,
  setRenewalCookie,
  setSessionCookies,
} from '#utils/session-cookies';

const NOW = new Date('2026-03-10T12:00:00.000Z');
const ACCESS = { value: 'access.value.signature', expiresAt: new Date(NOW.getTime() + 900_000) };
const RENEWAL = {
  value: 'renewal.value.signature',
  expiresAt: new Date(NOW.getTime() + 7_200_000),
};

/** One parsed `Set-Cookie` header: its name, value, and attributes in lower case. */
interface ParsedCookie {
  name: string;
  value: string;
  flags: Set<string>;
  attributes: Map<string, string>;
}

function parse(header: string): ParsedCookie {
  const [pair = '', ...rest] = header.split('; ');
  const separator = pair.indexOf('=');
  const flags = new Set<string>();
  const attributes = new Map<string, string>();
  for (const part of rest) {
    const equals = part.indexOf('=');
    if (equals === -1) flags.add(part.toLowerCase());
    else attributes.set(part.slice(0, equals).toLowerCase(), part.slice(equals + 1));
  }
  return { name: pair.slice(0, separator), value: pair.slice(separator + 1), flags, attributes };
}

/** Runs a handler in a real Express app, over plain http, and returns the cookies it sent. */
async function cookiesSentBy(handler: (response: express.Response) => void) {
  const app = express();
  app.get('/', (_request, response) => {
    handler(response);
    response.status(204).end();
  });
  const result = await request(app).get('/');
  const headers = result.headers['set-cookie'] as unknown as string[] | undefined;
  return { rawHeaders: headers ?? [], cookies: (headers ?? []).map(parse) };
}

const only = <Item>(items: readonly Item[]): Item => {
  expect(items).toHaveLength(1);
  return items[0] as Item;
};

describe('session cookies', () => {
  describe('names and paths', () => {
    it('names the cookies and scopes them as the design requires', () => {
      expect(ACCESS_COOKIE_NAME).toBe('access_credential');
      expect(RENEWAL_COOKIE_NAME).toBe('renewal_credential');
      expect(ACCESS_COOKIE_PATH).toBe('/api/v1');
      expect(RENEWAL_COOKIE_PATH).toBe('/api/v1/auth/refresh');
    });

    it('gives the two cookies different names', () => {
      expect(ACCESS_COOKIE_NAME).not.toBe(RENEWAL_COOKIE_NAME);
    });
  });

  describe('setting the access cookie', () => {
    it('carries the credential and every protective attribute', async () => {
      const { cookies } = await cookiesSentBy((response) => setAccessCookie(response, ACCESS, NOW));
      const cookie = only(cookies);

      expect(cookie.name).toBe('access_credential');
      expect(cookie.value).toBe(ACCESS.value);
      expect(cookie.flags).toContain('httponly');
      expect(cookie.flags).toContain('secure');
      expect(cookie.attributes.get('samesite')).toBe('Strict');
      expect(cookie.attributes.get('path')).toBe('/api/v1');
    });

    it('sets no domain', async () => {
      const { rawHeaders } = await cookiesSentBy((response) =>
        setAccessCookie(response, ACCESS, NOW),
      );
      expect(rawHeaders.join('\n').toLowerCase()).not.toContain('domain');
    });

    it('lives exactly as long as the credential', async () => {
      const { cookies } = await cookiesSentBy((response) => setAccessCookie(response, ACCESS, NOW));
      expect(only(cookies).attributes.get('max-age')).toBe('900');
    });

    it('sets the Secure flag over plain http, so local development can see it', async () => {
      // The test request is plain http. The server still sends the flag: it is never conditional.
      const { rawHeaders } = await cookiesSentBy((response) =>
        setAccessCookie(response, ACCESS, NOW),
      );
      expect(only(rawHeaders)).toMatch(/; Secure(;|$)/);
    });
  });

  describe('setting the renewal cookie', () => {
    it('carries the credential, every protective attribute, and the renewal path only', async () => {
      const { cookies } = await cookiesSentBy((response) =>
        setRenewalCookie(response, RENEWAL, NOW),
      );
      const cookie = only(cookies);

      expect(cookie.name).toBe('renewal_credential');
      expect(cookie.value).toBe(RENEWAL.value);
      expect(cookie.flags).toContain('httponly');
      expect(cookie.flags).toContain('secure');
      expect(cookie.attributes.get('samesite')).toBe('Strict');
      expect(cookie.attributes.get('path')).toBe('/api/v1/auth/refresh');
    });

    it('sets no domain', async () => {
      const { rawHeaders } = await cookiesSentBy((response) =>
        setRenewalCookie(response, RENEWAL, NOW),
      );
      expect(rawHeaders.join('\n').toLowerCase()).not.toContain('domain');
    });

    it('lives exactly as long as the credential', async () => {
      const { cookies } = await cookiesSentBy((response) =>
        setRenewalCookie(response, RENEWAL, NOW),
      );
      expect(only(cookies).attributes.get('max-age')).toBe('7200');
    });

    it('is not sent with the access path: its path is narrower than the access path', () => {
      expect(RENEWAL_COOKIE_PATH.startsWith(`${ACCESS_COOKIE_PATH}/`)).toBe(true);
      expect(RENEWAL_COOKIE_PATH).not.toBe(ACCESS_COOKIE_PATH);
    });
  });

  describe('lifetime', () => {
    it('never writes a negative life for a credential that has already ended', async () => {
      const ended = { value: 'x.y.z', expiresAt: new Date(NOW.getTime() - 5_000) };
      const { cookies } = await cookiesSentBy((response) => setAccessCookie(response, ended, NOW));
      expect(only(cookies).attributes.get('max-age')).toBe('0');
    });
  });

  describe('setting both', () => {
    it('sends two cookies, each with its own path', async () => {
      const { cookies } = await cookiesSentBy((response) =>
        setSessionCookies(response, { access: ACCESS, renewal: RENEWAL }, NOW),
      );

      expect(cookies.map((cookie) => cookie.name)).toEqual([
        'access_credential',
        'renewal_credential',
      ]);
      expect(cookies.map((cookie) => cookie.attributes.get('path'))).toEqual([
        '/api/v1',
        '/api/v1/auth/refresh',
      ]);
      for (const cookie of cookies) {
        expect(cookie.flags).toContain('httponly');
        expect(cookie.flags).toContain('secure');
        expect(cookie.attributes.get('samesite')).toBe('Strict');
        expect(cookie.attributes.has('domain')).toBe(false);
      }
    });
  });

  describe('clearing', () => {
    it('empties and expires the access cookie, with the path and flags it was set with', async () => {
      const set = await cookiesSentBy((response) => setAccessCookie(response, ACCESS, NOW));
      const cleared = await cookiesSentBy((response) => clearAccessCookie(response));
      const before = only(set.cookies);
      const after = only(cleared.cookies);

      expect(after.name).toBe('access_credential');
      expect(after.value).toBe('');
      expect(after.attributes.get('expires')).toBe('Thu, 01 Jan 1970 00:00:00 GMT');
      expect(after.attributes.get('path')).toBe(before.attributes.get('path'));
      expect(after.attributes.get('samesite')).toBe(before.attributes.get('samesite'));
      expect(after.flags).toContain('httponly');
      expect(after.flags).toContain('secure');
      expect(after.attributes.has('domain')).toBe(false);
    });

    it('empties and expires the renewal cookie, with the path and flags it was set with', async () => {
      const set = await cookiesSentBy((response) => setRenewalCookie(response, RENEWAL, NOW));
      const cleared = await cookiesSentBy((response) => clearRenewalCookie(response));
      const before = only(set.cookies);
      const after = only(cleared.cookies);

      expect(after.name).toBe('renewal_credential');
      expect(after.value).toBe('');
      expect(after.attributes.get('expires')).toBe('Thu, 01 Jan 1970 00:00:00 GMT');
      expect(after.attributes.get('path')).toBe('/api/v1/auth/refresh');
      expect(after.attributes.get('path')).toBe(before.attributes.get('path'));
      expect(after.attributes.get('samesite')).toBe(before.attributes.get('samesite'));
      expect(after.flags).toContain('httponly');
      expect(after.flags).toContain('secure');
      expect(after.attributes.has('domain')).toBe(false);
    });

    it('clears both cookies at once', async () => {
      const { cookies } = await cookiesSentBy((response) => clearSessionCookies(response));

      expect(cookies.map((cookie) => cookie.name)).toEqual([
        'access_credential',
        'renewal_credential',
      ]);
      expect(cookies.every((cookie) => cookie.value === '')).toBe(true);
      expect(cookies.map((cookie) => cookie.attributes.get('path'))).toEqual([
        '/api/v1',
        '/api/v1/auth/refresh',
      ]);
    });
  });
});

describe('reading the session cookies', () => {
  /** Answers with what the two readers return for the request's cookies. */
  async function read(cookie: string | undefined) {
    const app = express();
    app.use(cookieParser());
    app.get('/', (req, res) => {
      res.json({ access: readAccessCookie(req) ?? null, renewal: readRenewalCookie(req) ?? null });
    });
    const pending = request(app).get('/');
    const response = await (cookie === undefined ? pending : pending.set('Cookie', cookie));
    return response.body as { access: string | null; renewal: string | null };
  }

  it('hands over each cookie’s raw value, and only that cookie', async () => {
    expect(await read(`${ACCESS_COOKIE_NAME}=a.b.c; ${RENEWAL_COOKIE_NAME}=d.e.f`)).toEqual({
      access: 'a.b.c',
      renewal: 'd.e.f',
    });
    expect(await read(`${ACCESS_COOKIE_NAME}=a.b.c`)).toEqual({ access: 'a.b.c', renewal: null });
    expect(await read(`${RENEWAL_COOKIE_NAME}=d.e.f`)).toEqual({ access: null, renewal: 'd.e.f' });
  });

  it('returns nothing for a missing cookie, an empty one, or a request with no cookies', async () => {
    expect(await read(undefined)).toEqual({ access: null, renewal: null });
    expect(await read(`${ACCESS_COOKIE_NAME}=; ${RENEWAL_COOKIE_NAME}=`)).toEqual({
      access: null,
      renewal: null,
    });
    expect(await read('other=value')).toEqual({ access: null, renewal: null });
  });

  it('returns nothing for a value that is not plain text', async () => {
    const json = encodeURIComponent('j:{"a":1}');
    expect(await read(`${ACCESS_COOKIE_NAME}=${json}`)).toEqual({ access: null, renewal: null });
  });

  it('does not read the cookie when the cookie parser did not run', () => {
    const bare = { cookies: undefined } as unknown as Request;

    expect(readAccessCookie(bare)).toBeUndefined();
    expect(readRenewalCookie(bare)).toBeUndefined();
  });
});
