import { describe, expect, it } from 'vitest';
import type { ApiError } from '@/data-access';
import {
  EMAIL_FIELD_MESSAGE,
  INVALID_CREDENTIALS_MESSAGE,
  PASSWORD_FIELD_MESSAGE,
  RATE_LIMITED_MESSAGE,
  UNEXPECTED_SIGN_IN_MESSAGE,
  describeSignInFailure,
  validateSignIn,
} from './sign-in-errors';

const error = (code: ApiError['code'], extra: Partial<ApiError> = {}): ApiError => ({
  code,
  message: 'Words from the server that must not be shown',
  details: [],
  requestId: 'req_1',
  ...extra,
});

describe('validateSignIn', () => {
  it('accepts an email and a password', () => {
    expect(validateSignIn({ email: 'owner@example.com', password: 'x' })).toBeNull();
  });

  it.each(['', 'owner', 'owner@', '@example.com', 'owner@example', 'a b@example.com'])(
    'refuses the email "%s"',
    (email) => {
      expect(validateSignIn({ email, password: 'x' })).toEqual({ email: EMAIL_FIELD_MESSAGE });
    },
  );

  it('refuses an empty password and reports both problems together', () => {
    expect(validateSignIn({ email: '', password: '' })).toEqual({
      email: EMAIL_FIELD_MESSAGE,
      password: PASSWORD_FIELD_MESSAGE,
    });
  });
});

describe('describeSignInFailure', () => {
  it('gives one message for a wrong credential, never saying which', () => {
    expect(describeSignInFailure(error('INVALID_CREDENTIALS'))).toEqual({
      kind: 'message',
      message: INVALID_CREDENTIALS_MESSAGE,
    });
  });

  it('carries the wait of a block, or none when the server sent none', () => {
    expect(
      describeSignInFailure(error('SIGN_IN_TEMPORARILY_BLOCKED', { retryAfterSeconds: 900 })),
    ).toEqual({ kind: 'blocked', retryAfterSeconds: 900 });
    expect(describeSignInFailure(error('SIGN_IN_TEMPORARILY_BLOCKED'))).toEqual({
      kind: 'blocked',
      retryAfterSeconds: null,
    });
  });

  it('tells a rate limit apart from a block', () => {
    expect(describeSignInFailure(error('TOO_MANY_REQUESTS'))).toEqual({
      kind: 'message',
      message: RATE_LIMITED_MESSAGE,
    });
  });

  it('maps a validation failure to the fields it names, in its own words', () => {
    const failure = describeSignInFailure(
      error('VALIDATION_FAILED', {
        details: [
          { field: 'email', code: 'INVALID_FORMAT', message: 'Server words' },
          { field: 'password', code: 'REQUIRED', message: 'Server words' },
        ],
      }),
    );

    expect(failure).toEqual({
      kind: 'fields',
      errors: { email: EMAIL_FIELD_MESSAGE, password: PASSWORD_FIELD_MESSAGE },
    });
  });

  it('falls back to a general message for a validation failure that names no known field', () => {
    expect(describeSignInFailure(error('VALIDATION_FAILED'))).toEqual({
      kind: 'message',
      message: UNEXPECTED_SIGN_IN_MESSAGE,
    });
  });

  it('passes on the client wording of a failure to reach the server', () => {
    expect(
      describeSignInFailure(error('NETWORK_ERROR', { message: 'We could not reach the server.' })),
    ).toEqual({ kind: 'message', message: 'We could not reach the server.' });
  });

  it.each(['INTERNAL_ERROR', 'SERVICE_UNAVAILABLE', 'FORBIDDEN', 'UNKNOWN_ERROR'] as const)(
    'never shows the server wording of %s',
    (code) => {
      expect(describeSignInFailure(error(code))).toEqual({
        kind: 'message',
        message: UNEXPECTED_SIGN_IN_MESSAGE,
      });
    },
  );
});
