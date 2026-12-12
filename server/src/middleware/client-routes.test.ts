import { describe, expect, it } from 'vitest';
import { ADMIN_SHELL_PATH, classifyClientPath, PUBLIC_ROUTE_PATTERNS } from './client-routes.js';

describe('classifyClientPath', () => {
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
  ])('%s is a public page', (path) => {
    expect(classifyClientPath(path)).toBe('public');
  });

  it('knows an address for every pattern of the table', () => {
    for (const pattern of PUBLIC_ROUTE_PATTERNS) {
      expect(classifyClientPath(pattern.replace(':publicAddressName', 'example'))).toBe('public');
    }
  });

  it('ignores case and one trailing slash, as the client router does', () => {
    expect(classifyClientPath('/About')).toBe('public');
    expect(classifyClientPath('/projects/')).toBe('public');
    expect(classifyClientPath('/Blog/Some-Article/')).toBe('public');
  });

  it.each(['/admin', '/admin/', '/admin/sign-in', '/admin/projects', '/admin/anything/at/all'])(
    '%s belongs to the admin area',
    (path) => {
      expect(classifyClientPath(path)).toBe('admin');
    },
  );

  it('does not treat an address that only starts with the admin name as the admin area', () => {
    expect(ADMIN_SHELL_PATH).toBe('/admin');
    expect(classifyClientPath('/administrators')).toBe('unknown');
  });

  it.each([
    '/random-page',
    '/does-not-exist',
    '/about/team',
    '/projects/a/b',
    '/blog/a/b',
    '//about',
    '/projects//x',
    '/about.html',
  ])('%s is unknown', (path) => {
    expect(classifyClientPath(path)).toBe('unknown');
  });
});
