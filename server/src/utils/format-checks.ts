import { z } from 'zod';

/**
 * The two format rules that more than one layer applies (DV-006, DV-007, FR-VAL-016: the same
 * check holds however the input arrives). The data layer uses them in model validators, and
 * request schemas use them too, so a value one layer accepts is never rejected by the other.
 */

const WEB_ADDRESS_START = /^https?:\/\//i;
const WHITESPACE = /\s/;

/**
 * A complete, valid web address: it starts with `http://` or `https://`, has a host, and has no
 * whitespace. Other schemes, such as `javascript:` or `mailto:`, and partial addresses, such as
 * `example.com` or `//example.com`, are not web addresses. The value is checked as it is given,
 * so a leading or trailing space makes it invalid: trimming is a separate rule (DV-019).
 */
export function isWebAddress(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (!WEB_ADDRESS_START.test(value) || WHITESPACE.test(value)) return false;
  try {
    return new URL(value).hostname !== '';
  } catch {
    return false;
  }
}

const emailSchema = z.email();

/** A valid email address format (DV-007). It checks the format and nothing else. */
export function isEmailAddress(value: unknown): value is string {
  return typeof value === 'string' && emailSchema.safeParse(value).success;
}
