import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  PUBLIC_CACHE_CONTROL,
  sendRevalidatedItem,
  sendRevalidatedList,
  validatorOf,
} from '#utils/public-caching';

describe('validatorOf', () => {
  it('is a weak entity tag', () => {
    expect(validatorOf({ data: { a: 1 } })).toMatch(/^W\/"[A-Za-z0-9_-]{43}"$/);
  });

  it('is the same for the same body and different for a different body', () => {
    expect(validatorOf({ data: { a: 1 } })).toBe(validatorOf({ data: { a: 1 } }));
    expect(validatorOf({ data: { a: 1 } })).not.toBe(validatorOf({ data: { a: 2 } }));
  });
});

describe('sendRevalidatedItem', () => {
  const buildApp = (data: unknown) => {
    const app = express();
    app.get('/item', (_request, response) => sendRevalidatedItem(response, data));
    return app;
  };

  it('sends 200 with { data }, must-revalidate-before-reuse caching, and a validator', async () => {
    const response = await request(buildApp({ name: 'Alex' }))
      .get('/item')
      .expect(200);

    expect(response.body).toEqual({ data: { name: 'Alex' } });
    expect(response.headers['cache-control']).toBe(PUBLIC_CACHE_CONTROL);
    expect(response.headers['cache-control']).toBe('no-cache');
    expect(response.headers['etag']).toBe(validatorOf({ data: { name: 'Alex' } }));
  });

  it('answers 304 with no body when the request holds the same version', async () => {
    const app = buildApp({ name: 'Alex' });
    const first = await request(app).get('/item');

    const second = await request(app)
      .get('/item')
      .set('If-None-Match', first.headers['etag'] ?? '')
      .expect(304);

    expect(second.text).toBe('');
    expect(second.headers['etag']).toBe(first.headers['etag']);
    expect(second.headers['cache-control']).toBe('no-cache');
  });

  it('sends the whole body again when the request holds another version', async () => {
    const response = await request(buildApp({ name: 'Alex' }))
      .get('/item')
      .set('If-None-Match', 'W/"another-version"')
      .expect(200);

    expect(response.body).toEqual({ data: { name: 'Alex' } });
  });
});

describe('sendRevalidatedList', () => {
  it('sends { data, meta: { totalItems } } with the same caching rule and a validator', async () => {
    const app = express();
    app.get('/list', (_request, response) => sendRevalidatedList(response, ['a'], 3));

    const response = await request(app).get('/list').expect(200);

    expect(response.body).toEqual({ data: ['a'], meta: { totalItems: 3 } });
    expect(response.headers['cache-control']).toBe(PUBLIC_CACHE_CONTROL);
    expect(response.headers['etag']).toBe(validatorOf(response.body));
  });
});
