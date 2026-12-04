import { z } from 'zod';

/**
 * AUTH-01 request body (API_DESIGN.md Section 5.3): `email` in a valid email format, and `password`
 * that is not empty. Any other field is refused. The email is trimmed, because the stored one is
 * (DV-019). The password is never trimmed or changed: it is checked exactly as it was typed.
 *
 * A failure here is `422 VALIDATION_FAILED`, and its details name only the field and the rule. They
 * never repeat a value, so a password cannot reach a response or a log through them.
 */
export const signInSchemas = {
  body: z.strictObject({
    email: z.string().trim().min(1).pipe(z.email()),
    password: z.string().min(1),
  }),
};

export type SignInBody = z.output<typeof signInSchemas.body>;

/**
 * AUTH-05 request body (API_DESIGN.md Section 5.5): `currentPassword` that is not empty, and
 * `newPassword`. Any other field is refused. Neither password is trimmed or changed: both are used
 * exactly as typed.
 *
 * The new password has no length rule here. Its length, and whether it differs from the current
 * password, are the password policy (FR-VAL-013), which the service applies together with the
 * current-password check so that one response names every problem, with the contract's detail codes
 * `PASSWORD_TOO_WEAK` and `PASSWORD_UNCHANGED`. A failure here names only the field and the rule,
 * never a value.
 */
export const changePasswordSchemas = {
  body: z.strictObject({
    currentPassword: z.string().min(1),
    newPassword: z.string(),
  }),
};

export type ChangePasswordBody = z.output<typeof changePasswordSchemas.body>;
