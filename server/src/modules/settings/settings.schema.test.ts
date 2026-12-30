import { describe, expect, it } from 'vitest';
import { LONG_TEXT_LIMIT } from '#database/data-rules';
import { SETTING_LIMITS } from '#modules/settings/settings.model';
import { SETTINGS_REQUEST_LIMITS, updateSettingsSchemas } from '#modules/settings/settings.schema';
import { ValidationFailedError, type ErrorDetail } from '#utils/application-error';
import { validateInput } from '#utils/validation';

/**
 * The request body of ADM-SET-02 (`API_DESIGN.md` Sections 7.0 and 7.9), checked through the same
 * helper that the route uses, so the codes are the ones a client receives.
 */

const parse = (body: unknown) => validateInput('body', updateSettingsSchemas.body, body);

const detailsOf = (body: unknown): ErrorDetail[] => {
  try {
    parse(body);
  } catch (error) {
    if (error instanceof ValidationFailedError) return [...(error.details ?? [])];
    throw error;
  }
  throw new Error('The body was accepted');
};

const codesOf = (body: unknown) => detailsOf(body).map(({ field, code }) => `${field}:${code}`);

describe('ADM-SET-02 body: what is accepted', () => {
  it('accepts an empty body: nothing is provided, so nothing changes', () => {
    expect(parse({})).toEqual({});
  });

  it('accepts every text and list field of the contract', () => {
    const body = {
      ownerName: 'Alex Morgan',
      headline: 'Full Stack Engineer',
      homeIntroduction: 'Home',
      aboutNarrative: 'About',
      professionalBackground: 'Background',
      availabilityStatement: 'Open to roles',
      professionalLinks: [{ label: 'GitHub', address: 'https://github.com/example' }],
      publicContactDetails: [{ label: 'Email', value: 'alex@example.com' }],
      siteTitle: 'Title',
      siteDescription: 'Description',
    };

    expect(parse(body)).toEqual(body);
  });

  it('trims text (DV-019), in fields and in list entries', () => {
    expect(
      parse({
        ownerName: '  Alex  ',
        professionalLinks: [{ label: ' GitHub ', address: ' https://github.com/example ' }],
        publicContactDetails: [{ label: ' Email ', value: ' alex@example.com ' }],
      }),
    ).toEqual({
      ownerName: 'Alex',
      professionalLinks: [{ label: 'GitHub', address: 'https://github.com/example' }],
      publicContactDetails: [{ label: 'Email', value: 'alex@example.com' }],
    });
  });

  it('accepts null for each optional text field and each list: null clears', () => {
    const body = {
      homeIntroduction: null,
      aboutNarrative: null,
      professionalBackground: null,
      availabilityStatement: null,
      siteTitle: null,
      siteDescription: null,
      professionalLinks: null,
      publicContactDetails: null,
    };

    expect(parse(body)).toEqual(body);
  });

  it('accepts an empty list: the whole list is replaced by nothing', () => {
    expect(parse({ professionalLinks: [], publicContactDetails: [] })).toEqual({
      professionalLinks: [],
      publicContactDetails: [],
    });
  });
});

describe('ADM-SET-02 body: required name and headline', () => {
  it.each(['ownerName', 'headline'])('%s cannot be blank', (field) => {
    expect(codesOf({ [field]: '' })).toEqual([`${field}:REQUIRED`]);
    expect(codesOf({ [field]: '   ' })).toEqual([`${field}:REQUIRED`]);
  });

  it.each(['ownerName', 'headline'])('%s cannot be cleared with null', (field) => {
    expect(codesOf({ [field]: null })).toEqual([`${field}:REQUIRED`]);
  });

  it.each(['ownerName', 'headline'])('%s must be text', (field) => {
    expect(codesOf({ [field]: 42 })).toEqual([`${field}:INVALID_FORMAT`]);
  });

  it('reports every problem together, not one at a time', () => {
    expect(codesOf({ ownerName: '', headline: '' })).toEqual([
      'ownerName:REQUIRED',
      'headline:REQUIRED',
    ]);
  });
});

describe('ADM-SET-02 body: optional text', () => {
  it.each([
    'homeIntroduction',
    'aboutNarrative',
    'professionalBackground',
    'availabilityStatement',
    'siteTitle',
    'siteDescription',
  ])('%s cannot be blank: null is how a value is removed', (field) => {
    const [detail] = detailsOf({ [field]: '  ' });

    expect(detail).toMatchObject({ field, code: 'REQUIRED' });
    expect(detail?.message).toContain('null');
  });
});

describe('ADM-SET-02 body: limits', () => {
  it('uses the same limits as the data layer', () => {
    expect(SETTINGS_REQUEST_LIMITS).toMatchObject({
      ownerName: SETTING_LIMITS.ownerName,
      headline: SETTING_LIMITS.headline,
      availabilityStatement: SETTING_LIMITS.availabilityStatement,
      siteTitle: SETTING_LIMITS.siteTitle,
      siteDescription: SETTING_LIMITS.siteDescription,
      linkLabel: SETTING_LIMITS.linkLabel,
      contactDetailLabel: SETTING_LIMITS.contactDetailLabel,
      contactDetailValue: SETTING_LIMITS.contactDetailValue,
      longText: LONG_TEXT_LIMIT,
    });
  });

  const at = (length: number) => 'x'.repeat(length);
  const cases: [string, (value: string) => unknown, number][] = [
    ['ownerName', (value) => ({ ownerName: value }), SETTING_LIMITS.ownerName],
    ['headline', (value) => ({ headline: value }), SETTING_LIMITS.headline],
    ['homeIntroduction', (value) => ({ homeIntroduction: value }), LONG_TEXT_LIMIT],
    ['aboutNarrative', (value) => ({ aboutNarrative: value }), LONG_TEXT_LIMIT],
    ['professionalBackground', (value) => ({ professionalBackground: value }), LONG_TEXT_LIMIT],
    [
      'availabilityStatement',
      (value) => ({ availabilityStatement: value }),
      SETTING_LIMITS.availabilityStatement,
    ],
    ['siteTitle', (value) => ({ siteTitle: value }), SETTING_LIMITS.siteTitle],
    ['siteDescription', (value) => ({ siteDescription: value }), SETTING_LIMITS.siteDescription],
    [
      'professionalLinks[0].label',
      (value) => ({ professionalLinks: [{ label: value, address: 'https://example.com' }] }),
      SETTING_LIMITS.linkLabel,
    ],
    [
      'publicContactDetails[0].label',
      (value) => ({ publicContactDetails: [{ label: value, value: 'v' }] }),
      SETTING_LIMITS.contactDetailLabel,
    ],
    [
      'publicContactDetails[0].value',
      (value) => ({ publicContactDetails: [{ label: 'l', value }] }),
      SETTING_LIMITS.contactDetailValue,
    ],
  ];

  it.each(cases)('%s: the limit itself is accepted', (_field, build, limit) => {
    expect(() => parse(build(at(limit)))).not.toThrow();
  });

  it.each(cases)('%s: one character more is rejected as TOO_LONG', (field, build, limit) => {
    expect(codesOf(build(at(limit + 1)))).toEqual([`${field}:TOO_LONG`]);
  });

  it('counts a limit after trimming, so spaces around a value do not use it up', () => {
    expect(() => parse({ ownerName: `  ${at(SETTING_LIMITS.ownerName)}  ` })).not.toThrow();
  });
});

describe('ADM-SET-02 body: list entries', () => {
  it('rejects a blank label and a blank address in a link', () => {
    expect(codesOf({ professionalLinks: [{ label: '', address: '' }] })).toEqual([
      'professionalLinks[0].label:REQUIRED',
      'professionalLinks[0].address:REQUIRED',
    ]);
  });

  it('rejects a blank label and a blank value in a contact detail', () => {
    expect(codesOf({ publicContactDetails: [{ label: ' ', value: ' ' }] })).toEqual([
      'publicContactDetails[0].label:REQUIRED',
      'publicContactDetails[0].value:REQUIRED',
    ]);
  });

  it('names the entry that is blank when only one of several is', () => {
    expect(
      codesOf({
        professionalLinks: [
          { label: 'GitHub', address: 'https://github.com/example' },
          { label: '', address: 'https://example.com' },
        ],
      }),
    ).toEqual(['professionalLinks[1].label:REQUIRED']);
  });

  it('rejects an entry that is not an object, such as a blank text', () => {
    expect(
      codesOf({ professionalLinks: ['', { label: 'a', address: 'https://a.example' }] }),
    ).toEqual(['professionalLinks[0]:INVALID_FORMAT']);
  });

  it.each(['example.com', '//example.com', 'ftp://example.com', 'javascript:alert(1)', 'https://'])(
    'rejects %s as a link address (INVALID_URL)',
    (address) => {
      expect(codesOf({ professionalLinks: [{ label: 'x', address }] })).toEqual([
        'professionalLinks[0].address:INVALID_URL',
      ]);
    },
  );

  it('rejects a field in an entry that the contract does not name', () => {
    expect(
      codesOf({
        professionalLinks: [{ label: 'x', address: 'https://example.com', visibility: 'private' }],
      }),
    ).toEqual(['professionalLinks[0].visibility:UNKNOWN_FIELD']);
  });

  it('rejects a list that is not a list', () => {
    expect(codesOf({ professionalLinks: 'https://example.com' })).toEqual([
      'professionalLinks:INVALID_FORMAT',
    ]);
  });
});

describe('ADM-SET-02 body: unknown and read-only fields', () => {
  it('rejects a field that is not part of the contract', () => {
    expect(codesOf({ unknownField: 'test' })).toEqual(['unknownField:UNKNOWN_FIELD']);
  });

  it.each(['id', 'createdAt', 'updatedAt'])('rejects %s as read-only', (field) => {
    expect(codesOf({ [field]: '2026-01-01T00:00:00.000Z' })).toEqual([`${field}:READ_ONLY`]);
  });

  it.each(['contentAreaChanges', 'profileImage', 'defaultShareImage', '_id', '__v'])(
    'does not accept %s',
    (field) => {
      expect(codesOf({ [field]: null })).toEqual([`${field}:UNKNOWN_FIELD`]);
    },
  );

  it('rejects the private change list even when it is given with a plausible value', () => {
    expect(
      codesOf({
        contentAreaChanges: [{ area: 'settings', lastChangedAt: '2026-01-01T00:00:00Z' }],
      }),
    ).toEqual(['contentAreaChanges:UNKNOWN_FIELD']);
  });

  it('rejects an unknown field next to valid ones, and changes nothing', () => {
    expect(codesOf({ ownerName: 'Alex', unknownField: 'test' })).toEqual([
      'unknownField:UNKNOWN_FIELD',
    ]);
  });

  it('has no Skills field: the Skills module is a separate entity (M7.2)', () => {
    expect(codesOf({ skills: ['React', 'Node.js'] })).toEqual(['skills:UNKNOWN_FIELD']);
  });
});
