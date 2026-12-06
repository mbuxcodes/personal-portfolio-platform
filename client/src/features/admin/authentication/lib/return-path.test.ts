import { describe, expect, it } from 'vitest';
import { pathnameOf, readReturnPath } from './return-path';

describe('readReturnPath', () => {
  it.each(['/admin', '/admin/projects', '/admin/articles?page=2', '/admin/account#top'])(
    'returns the admin address %s',
    (from) => {
      expect(readReturnPath({ from })).toBe(from);
    },
  );

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['text', '/admin/projects'],
    ['no address', {}],
    ['a number', { from: 3 }],
    ['another site', { from: 'https://evil.example/admin' }],
    ['a protocol-relative address', { from: '//evil.example' }],
    ['a public page', { from: '/projects' }],
    ['a look-alike prefix', { from: '/administrator' }],
    ['a backslash trick', { from: '/admin\\evil' }],
    ['a double slash inside', { from: '/admin//evil.example' }],
    ['the sign-in page', { from: '/admin/sign-in' }],
    ['the sign-in page with a query', { from: '/admin/sign-in?x=1' }],
  ])('goes to the Dashboard for %s', (_name, state) => {
    expect(readReturnPath(state)).toBe('/admin');
  });
});

describe('pathnameOf', () => {
  it('drops the query and the hash', () => {
    expect(pathnameOf('/admin/articles?page=2#top')).toBe('/admin/articles');
    expect(pathnameOf('/admin/account')).toBe('/admin/account');
  });
});
