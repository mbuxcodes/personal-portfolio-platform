import { describe, expect, it } from 'vitest';
import type { ApiError } from '@/data-access';
import {
  CONFIRM_MISMATCH_MESSAGE,
  CURRENT_REQUIRED_MESSAGE,
  FIELD_FALLBACK_MESSAGE,
  INCORRECT_MESSAGE,
  NEW_REQUIRED_MESSAGE,
  NEW_TOO_SHORT_MESSAGE,
  RATE_LIMITED_MESSAGE,
  UNCHANGED_MESSAGE,
  UNEXPECTED_MESSAGE,
  describePasswordChangeFailure,
  validatePasswordChange,
} from './password-errors';

const error = (code: ApiError['code'], details: ApiError['details'] = []): ApiError => ({
  code,
  message: 'Server words that must not be shown',
  details,
  requestId: 'req_1',
});

const detail = (field: string, code: string) => ({ field, code, message: 'Server words' });

describe('validatePasswordChange', () => {
  const valid = {
    currentPassword: 'old password',
    newPassword: 'a long enough new password',
    confirmPassword: 'a long enough new password',
  };

  it('accepts a complete, matching form', () => {
    expect(validatePasswordChange(valid)).toBeNull();
  });

  it('asks for every field', () => {
    expect(
      validatePasswordChange({ currentPassword: '', newPassword: '', confirmPassword: '' }),
    ).toEqual({
      currentPassword: CURRENT_REQUIRED_MESSAGE,
      newPassword: NEW_REQUIRED_MESSAGE,
    });
  });

  it('counts characters, not bytes: 11 emoji are too short and 12 are enough', () => {
    const eleven = '🔒'.repeat(11);
    const twelve = '🔒'.repeat(12);

    expect(
      validatePasswordChange({ ...valid, newPassword: eleven, confirmPassword: eleven })
        ?.newPassword,
    ).toBe(NEW_TOO_SHORT_MESSAGE);
    expect(
      validatePasswordChange({ ...valid, newPassword: twelve, confirmPassword: twelve }),
    ).toBeNull();
  });

  it('refuses a repeat that differs', () => {
    expect(validatePasswordChange({ ...valid, confirmPassword: 'something else' })).toEqual({
      confirmPassword: CONFIRM_MISMATCH_MESSAGE,
    });
  });

  it('leaves "incorrect" and "unchanged" to the server', () => {
    expect(
      validatePasswordChange({
        ...valid,
        currentPassword: 'x',
        newPassword: 'x'.repeat(12),
        confirmPassword: 'x'.repeat(12),
      }),
    ).toBeNull();
  });
});

describe('describePasswordChangeFailure', () => {
  it('maps every detail code of the contract at its field, in the client words', () => {
    expect(
      describePasswordChangeFailure(
        error('VALIDATION_FAILED', [detail('currentPassword', 'INCORRECT')]),
      ),
    ).toEqual({ kind: 'fields', errors: { currentPassword: INCORRECT_MESSAGE } });

    expect(
      describePasswordChangeFailure(
        error('VALIDATION_FAILED', [detail('newPassword', 'PASSWORD_TOO_WEAK')]),
      ),
    ).toEqual({ kind: 'fields', errors: { newPassword: NEW_TOO_SHORT_MESSAGE } });

    expect(
      describePasswordChangeFailure(
        error('VALIDATION_FAILED', [detail('newPassword', 'PASSWORD_UNCHANGED')]),
      ),
    ).toEqual({ kind: 'fields', errors: { newPassword: UNCHANGED_MESSAGE } });
  });

  it('shows problems with both fields together', () => {
    expect(
      describePasswordChangeFailure(
        error('VALIDATION_FAILED', [
          detail('currentPassword', 'INCORRECT'),
          detail('newPassword', 'PASSWORD_TOO_WEAK'),
        ]),
      ),
    ).toEqual({
      kind: 'fields',
      errors: { currentPassword: INCORRECT_MESSAGE, newPassword: NEW_TOO_SHORT_MESSAGE },
    });
  });

  it('uses a general line for a detail code it does not know', () => {
    expect(
      describePasswordChangeFailure(
        error('VALIDATION_FAILED', [detail('newPassword', 'NEW_RULE')]),
      ),
    ).toEqual({ kind: 'fields', errors: { newPassword: FIELD_FALLBACK_MESSAGE } });
  });

  it('uses a form message when validation names no password field', () => {
    expect(
      describePasswordChangeFailure(error('VALIDATION_FAILED', [detail('other', 'X')])),
    ).toEqual({
      kind: 'message',
      message: UNEXPECTED_MESSAGE,
    });
  });

  it('says nothing when the session ended: the guard takes over', () => {
    expect(describePasswordChangeFailure(error('SESSION_EXPIRED'))).toEqual({
      kind: 'session-ended',
    });
    expect(describePasswordChangeFailure(error('UNAUTHENTICATED'))).toEqual({
      kind: 'session-ended',
    });
  });

  it('explains a rate limit', () => {
    expect(describePasswordChangeFailure(error('TOO_MANY_REQUESTS'))).toEqual({
      kind: 'message',
      message: RATE_LIMITED_MESSAGE,
    });
  });

  it('passes on the client wording of a network failure, and nothing else of the server', () => {
    expect(
      describePasswordChangeFailure({
        ...error('NETWORK_ERROR'),
        message: 'We could not reach the server.',
      }),
    ).toEqual({ kind: 'message', message: 'We could not reach the server.' });
    expect(describePasswordChangeFailure(error('INTERNAL_ERROR'))).toEqual({
      kind: 'message',
      message: UNEXPECTED_MESSAGE,
    });
  });
});
