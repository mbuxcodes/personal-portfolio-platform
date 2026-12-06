import { mapFieldErrors, type ApiError } from '@/data-access';

export const PASSWORD_MIN_LENGTH = 12;

export const CURRENT_REQUIRED_MESSAGE = 'Enter your current password.';
export const NEW_REQUIRED_MESSAGE = 'Enter a new password.';
export const NEW_TOO_SHORT_MESSAGE = `The new password must have at least ${PASSWORD_MIN_LENGTH} characters.`;
export const CONFIRM_MISMATCH_MESSAGE = 'The two new passwords are not the same.';
export const INCORRECT_MESSAGE = 'The current password is incorrect.';
export const UNCHANGED_MESSAGE = 'The new password must be different from the current password.';
export const FIELD_FALLBACK_MESSAGE = 'Check this password and try again.';
export const RATE_LIMITED_MESSAGE = 'Too many attempts. Wait a few minutes, then try again.';
export const UNEXPECTED_MESSAGE = 'The password was not changed. Please try again.';

export interface PasswordFieldErrors {
  currentPassword?: string;
  newPassword?: string;
  confirmPassword?: string;
}

export type PasswordChangeFailure =
  /** The Admin is told at the fields. */
  | { kind: 'fields'; errors: PasswordFieldErrors }
  /** The Admin is told for the form as a whole. */
  | { kind: 'message'; message: string }
  /** The session ended: the guard sends the Admin to sign in, so the page says nothing. */
  | { kind: 'session-ended' };

export interface PasswordInput {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

/** Checks the form before it is sent. `PASSWORD_UNCHANGED` and `INCORRECT` are the server's to say. */
export function validatePasswordChange(input: PasswordInput): PasswordFieldErrors | null {
  const errors: PasswordFieldErrors = {};

  if (input.currentPassword === '') errors.currentPassword = CURRENT_REQUIRED_MESSAGE;
  if (input.newPassword === '') {
    errors.newPassword = NEW_REQUIRED_MESSAGE;
  } else if ([...input.newPassword].length < PASSWORD_MIN_LENGTH) {
    errors.newPassword = NEW_TOO_SHORT_MESSAGE;
  }
  if (input.confirmPassword !== input.newPassword)
    errors.confirmPassword = CONFIRM_MISMATCH_MESSAGE;

  return Object.keys(errors).length > 0 ? errors : null;
}

function messageForDetail(field: string, code: string): string {
  if (field === 'currentPassword' && code === 'INCORRECT') return INCORRECT_MESSAGE;
  if (field === 'newPassword' && code === 'PASSWORD_TOO_WEAK') return NEW_TOO_SHORT_MESSAGE;
  if (field === 'newPassword' && code === 'PASSWORD_UNCHANGED') return UNCHANGED_MESSAGE;
  return FIELD_FALLBACK_MESSAGE;
}

/**
 * Maps every failure of AUTH-05 (API_DESIGN.md Section 5.5) to what the page shows. The words are
 * the client's own, chosen by the detail code, so nothing the server wrote and nothing about how it
 * decides is shown.
 */
export function describePasswordChangeFailure(error: ApiError): PasswordChangeFailure {
  switch (error.code) {
    case 'SESSION_EXPIRED':
    case 'UNAUTHENTICATED':
      return { kind: 'session-ended' };
    case 'TOO_MANY_REQUESTS':
      return { kind: 'message', message: RATE_LIMITED_MESSAGE };
    case 'VALIDATION_FAILED': {
      const errors: PasswordFieldErrors = {};
      for (const detail of mapFieldErrors(error.details).all) {
        const field = detail.path;
        if ((field === 'currentPassword' || field === 'newPassword') && !errors[field]) {
          errors[field] = messageForDetail(field, detail.code);
        }
      }
      return Object.keys(errors).length > 0
        ? { kind: 'fields', errors }
        : { kind: 'message', message: UNEXPECTED_MESSAGE };
    }
    case 'NETWORK_ERROR':
    case 'INVALID_RESPONSE':
      return { kind: 'message', message: error.message };
    default:
      return { kind: 'message', message: UNEXPECTED_MESSAGE };
  }
}
