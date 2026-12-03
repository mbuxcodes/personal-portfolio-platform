import type { Mapper } from '#utils/mapper';

/** What the sign-in service hands over about the Admin. The mapper reads two fields from it. */
export interface SignedInUserSource {
  readonly _id: { toString(): string };
  readonly email: string;
}

/** The user of AUTH-01 and AUTH-04 (API_DESIGN.md Sections 5.3 and 5.4): the identifier and the email. */
export interface SignedInUserView {
  id: string;
  email: string;
}

/**
 * The only shape of the Admin that the auth endpoints return. It names both fields, so a password
 * hash, a failed-attempt count, a block time, or any field added to the User later cannot appear in
 * a response.
 */
export const toSignedInUser: Mapper<SignedInUserSource, SignedInUserView> = (user) => ({
  id: user._id.toString(),
  email: user.email,
});
