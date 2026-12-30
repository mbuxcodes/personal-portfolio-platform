import { z } from 'zod';
import { isWebAddress } from '#utils/format-checks';

/**
 * ADM-SET-02 request body (`API_DESIGN.md` Section 7.9 and Section 7.0): the text and list fields of
 * the portfolio information. Every field is optional, because a provided field changes and an
 * omitted field does not.
 *
 * - `ownerName` and `headline` are required fields of the Setting, so they may be left out of a
 *   request but can never be blank or `null`.
 * - The other text fields may be `null`, which clears them. A blank text is refused: an optional
 *   value that is not there holds nothing (DV-018), and `null` is how a client says so.
 * - A list is replaced as a whole when it is given. `null` clears it to an empty list. An entry
 *   with a blank part is refused, and so is an entry with a field that the contract does not name.
 * - Any other field is refused. The server's own fields (`id`, `createdAt`, `updatedAt`) are
 *   `READ_ONLY`, and everything else is `UNKNOWN_FIELD`: the shared validation (`validateInput`)
 *   decides which, so this schema only has to be strict. The images are not text and have their own
 *   endpoints (ADM-SET-03 to ADM-SET-08, Phase 9), so they are unknown here.
 *
 * The limits are those of the contract. The Setting model states the same limits for the data
 * layer, and `settings.schema.test.ts` fails if the two ever differ. A schema cannot import the
 * model (ARCHITECTURE_DESIGN.md Section 7.2), so the numbers are written here too.
 *
 * Text is trimmed (DV-019), and a failure names only the field and the rule, never the value.
 */
export const SETTINGS_REQUEST_LIMITS = {
  ownerName: 100,
  headline: 150,
  longText: 20_000,
  availabilityStatement: 200,
  siteTitle: 150,
  siteDescription: 300,
  linkLabel: 50,
  contactDetailLabel: 50,
  contactDetailValue: 200,
} as const;

const LIMITS = SETTINGS_REQUEST_LIMITS;

/** A text that cannot be blank. A blank value is `REQUIRED`, whatever the field. */
const text = (maximum: number) => z.string().trim().min(1, { abort: true }).max(maximum);

/** An optional text: it is given, or it is `null` to remove it. It cannot be blank. */
const optionalText = (maximum: number) =>
  z
    .string()
    .trim()
    .min(1, { abort: true, error: 'This value cannot be blank. Send null to remove it.' })
    .max(maximum)
    .nullable();

const webAddress = z
  .string()
  .trim()
  .min(1, { abort: true })
  .refine(isWebAddress, {
    error: 'Address must be a complete, valid web address.',
    params: { code: 'INVALID_URL' },
  });

const link = z.strictObject({
  label: text(LIMITS.linkLabel),
  address: webAddress,
});

const contactDetail = z.strictObject({
  label: text(LIMITS.contactDetailLabel),
  value: text(LIMITS.contactDetailValue),
});

export const updateSettingsSchemas = {
  body: z.strictObject({
    ownerName: text(LIMITS.ownerName).optional(),
    headline: text(LIMITS.headline).optional(),
    homeIntroduction: optionalText(LIMITS.longText).optional(),
    aboutNarrative: optionalText(LIMITS.longText).optional(),
    professionalBackground: optionalText(LIMITS.longText).optional(),
    availabilityStatement: optionalText(LIMITS.availabilityStatement).optional(),
    professionalLinks: z.array(link).nullable().optional(),
    publicContactDetails: z.array(contactDetail).nullable().optional(),
    siteTitle: optionalText(LIMITS.siteTitle).optional(),
    siteDescription: optionalText(LIMITS.siteDescription).optional(),
  }),
};

export type UpdateSettingsBody = z.output<typeof updateSettingsSchemas.body>;
