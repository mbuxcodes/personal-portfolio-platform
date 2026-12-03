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
