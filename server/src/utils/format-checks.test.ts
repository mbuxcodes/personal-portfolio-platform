import { describe, expect, it } from 'vitest';
import { isEmailAddress, isWebAddress } from '#utils/format-checks';

describe('isWebAddress', () => {
  it.each([
    'https://example.com',
    'http://example.com',
    'HTTPS://Example.com/Path?query=1#section',
    'https://sub.example.co.uk:8443/a/b',
    'http://localhost:3000',
    'https://127.0.0.1/health',
  ])('accepts %s', (value) => {
    expect(isWebAddress(value)).toBe(true);
  });

  it.each([
    '',
    '   ',
    'example.com',
    'www.example.com',
    '//example.com',
    'https://',
    'https:// example.com',
    ' https://example.com',
    'https://example.com ',
    'https://exa mple.com',
    'javascript:alert(1)',
    'mailto:owner@example.com',
    'ftp://example.com',
    'data:text/html,hello',
    'https:example.com',
  ])('rejects %j', (value) => {
    expect(isWebAddress(value)).toBe(false);
  });

  it.each([undefined, null, 42, {}, ['https://example.com']])(
    'rejects a value that is not text: %j',
    (value) => {
      expect(isWebAddress(value)).toBe(false);
    },
  );
});

describe('isEmailAddress', () => {
  it.each(['owner@example.com', 'first.last+tag@sub.example.co.uk', 'a@b.io'])(
    'accepts %s',
    (value) => {
      expect(isEmailAddress(value)).toBe(true);
    },
  );

  it.each(['', '   ', 'owner', 'owner@', '@example.com', 'owner@example', 'a b@example.com'])(
    'rejects %j',
    (value) => {
      expect(isEmailAddress(value)).toBe(false);
    },
  );

  it.each([undefined, null, 42, {}])('rejects a value that is not text: %j', (value) => {
    expect(isEmailAddress(value)).toBe(false);
  });
});
