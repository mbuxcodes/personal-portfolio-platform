import { mapFieldErrors, type ApiError } from '@/data-access';

export const INVALID_CREDENTIALS_MESSAGE = 'The email or password is incorrect.';
export const RATE_LIMITED_MESSAGE = 'Too many sign-in requests. Wait a moment, then try again.';
export const UNEXPECTED_SIGN_IN_MESSAGE = 'Sign-in did not work. Please try again.';
export const EMAIL_FIELD_MESSAGE = 'Enter a valid email address.';
export const PASSWORD_FIELD_MESSAGE = 'Enter your password.';

export interface SignInFieldErrors {
  email?: string;
  password?: string;
}

/** What a failed sign-in means for the page. The words are ours, never the server's. */
export type SignInFailure =
  | { kind: 'message'; message: string }
  | { kind: 'blocked'; retryAfterSeconds: number | null }
  | { kind: 'fields'; errors: SignInFieldErrors };

/** Checks the form before it is sent. Returns the problems, or `null` when it can be sent. */
export function validateSignIn(input: {
  email: string;
  password: string;
}): SignInFieldErrors | null {
  const errors: SignInFieldErrors = {};

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) {
    errors.email = EMAIL_FIELD_MESSAGE;
  }
  if (input.password === '') {
    errors.password = PASSWORD_FIELD_MESSAGE;
  }

  return Object.keys(errors).length > 0 ? errors : null;
}

/**
 * Maps every sign-in failure of the contract (API_DESIGN.md Section 5.3) to what the page shows.
 * A wrong email and a wrong password are one message, because the server never says which and the
 * page must not either.
 */
export function describeSignInFailure(error: ApiError): SignInFailure {
  switch (error.code) {
    case 'INVALID_CREDENTIALS':
      return { kind: 'message', message: INVALID_CREDENTIALS_MESSAGE };
    case 'SIGN_IN_TEMPORARILY_BLOCKED':
      return { kind: 'blocked', retryAfterSeconds: error.retryAfterSeconds ?? null };
    case 'TOO_MANY_REQUESTS':
      return { kind: 'message', message: RATE_LIMITED_MESSAGE };
    case 'VALIDATION_FAILED': {
      const mapped = mapFieldErrors(error.details);
      const errors: SignInFieldErrors = {};
      if (mapped.byField['email']) errors.email = EMAIL_FIELD_MESSAGE;
      if (mapped.byField['password']) errors.password = PASSWORD_FIELD_MESSAGE;
      return Object.keys(errors).length > 0
        ? { kind: 'fields', errors }
        : { kind: 'message', message: UNEXPECTED_SIGN_IN_MESSAGE };
    }
    case 'NETWORK_ERROR':
    case 'INVALID_RESPONSE':
      // The client's own wording: it names the problem and says nothing about the server.
      return { kind: 'message', message: error.message };
    default:
      return { kind: 'message', message: UNEXPECTED_SIGN_IN_MESSAGE };
  }
}
