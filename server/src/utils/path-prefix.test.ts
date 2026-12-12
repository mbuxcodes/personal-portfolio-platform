import { describe, expect, it } from 'vitest';
import { isAtOrUnder } from './path-prefix.js';

describe('isAtOrUnder', () => {
  it.each([
    ['/api', '/api'],
    ['/api/v1', '/api'],
    ['/api/v1/admin/settings', '/api/v1/admin'],
    ['/API/V1/Admin', '/api/v1/admin'],
    ['/api/', '/api'],
  ])('%s is at or under %s', (path, prefix) => {
    expect(isAtOrUnder(path, prefix)).toBe(true);
  });

  it.each([
    ['/apiary', '/api'],
    ['/api-docs', '/api'],
    ['/api/v1/administrators', '/api/v1/admin'],
    ['/', '/api'],
    ['/about/api', '/api'],
  ])('%s is not at or under %s', (path, prefix) => {
    expect(isAtOrUnder(path, prefix)).toBe(false);
  });
});
