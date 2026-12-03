import { describe, expect, it } from 'vitest';
import { toSignedInUser } from './auth.mappers.js';

describe('toSignedInUser', () => {
  it('returns the identifier as text and the email, and nothing else', () => {
    const source = {
      _id: { toString: () => '000000000000000000000001' },
      email: 'owner@example.com',
      passwordHash: '$argon2id$secret',
      failedSignInCount: 3,
      lockedUntil: new Date(),
      sessionsValidFrom: new Date(),
    };

    const view = toSignedInUser(source);

    expect(view).toEqual({ id: '000000000000000000000001', email: 'owner@example.com' });
    expect(Object.keys(view)).toEqual(['id', 'email']);
    expect(JSON.stringify(view)).not.toMatch(/argon2|failed|locked|sessions/i);
  });
});
