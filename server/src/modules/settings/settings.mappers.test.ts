import { describe, expect, it } from 'vitest';
import { SETTING_ID, SETTING_PUBLIC_FIELDS } from '#modules/settings/settings.model';
import { toAdminSetting, toPublicSetting } from '#modules/settings/settings.mappers';

/**
 * The allow-lists of the Setting (ADR-18). The tests describe what each audience may see by name,
 * and then try to make something else appear: every field that is not on the list is given a value
 * that cannot be mistaken for anything else, and none of them may be found in the output.
 */

const PUBLIC_FIELDS = [
  'ownerName',
  'headline',
  'homeIntroduction',
  'aboutNarrative',
  'professionalBackground',
  'profileImage',
  'availabilityStatement',
  'professionalLinks',
  'publicContactDetails',
  'siteTitle',
  'siteDescription',
  'defaultShareImage',
].sort();

const ADMIN_FIELDS = [...PUBLIC_FIELDS, 'id', 'createdAt', 'updatedAt'].sort();

const CREATED = new Date('2026-12-01T08:00:00.000Z');
const UPDATED = new Date('2026-12-14T09:30:00.000Z');

/** A stored Setting with every public field filled. */
const storedSetting = () => ({
  _id: SETTING_ID,
  ownerName: 'Alex Morgan',
  headline: 'Full Stack Software Engineer',
  homeIntroduction: 'I build reliable web applications.',
  aboutNarrative: 'A software engineer with a focus on maintainable systems.',
  professionalBackground: 'Five years of production work.',
  availabilityStatement: 'Open to full-time roles from January.',
  professionalLinks: [{ label: 'GitHub', address: 'https://github.com/example' }],
  publicContactDetails: [{ label: 'Email', value: 'alex@example.com' }],
  siteTitle: 'Alex Morgan, Full Stack Engineer',
  siteDescription: 'Portfolio, projects, and writing by Alex Morgan.',
  createdAt: CREATED,
  updatedAt: UPDATED,
});

/** What the repository really hands over besides the public fields: the private and system fields. */
const PRIVATE_FIELDS = [
  'contentAreaChanges',
  '__v',
  'internalNotes',
  'passwordHash',
  'sessionsValidFrom',
  'secretToken',
  'lastEditedBy',
] as const;

/**
 * A stored Setting in which every private or internal field holds its own canary. The canary of a
 * field is its name, so a leak says which field leaked.
 */
function storedSettingWithCanaries() {
  const canaries = Object.fromEntries(PRIVATE_FIELDS.map((name) => [name, `CANARY:${name}`]));
  return { ...storedSetting(), ...canaries, contentAreaChanges: 'CANARY:contentAreaChanges' };
}

describe('the public mapper (PUB-SET-01)', () => {
  it('names exactly the public fields of the Setting', () => {
    expect(Object.keys(toPublicSetting(storedSetting())).sort()).toEqual(PUBLIC_FIELDS);
    // The mapper's list and the model's list of public fields are the same list.
    expect([...SETTING_PUBLIC_FIELDS].sort()).toEqual(PUBLIC_FIELDS);
  });

  it('returns the contract shape, with the images null until Phase 9', () => {
    expect(toPublicSetting(storedSetting())).toEqual({
      ownerName: 'Alex Morgan',
      headline: 'Full Stack Software Engineer',
      homeIntroduction: 'I build reliable web applications.',
      aboutNarrative: 'A software engineer with a focus on maintainable systems.',
      professionalBackground: 'Five years of production work.',
      profileImage: null,
      availabilityStatement: 'Open to full-time roles from January.',
      professionalLinks: [{ label: 'GitHub', address: 'https://github.com/example' }],
      publicContactDetails: [{ label: 'Email', value: 'alex@example.com' }],
      siteTitle: 'Alex Morgan, Full Stack Engineer',
      siteDescription: 'Portfolio, projects, and writing by Alex Morgan.',
      defaultShareImage: null,
    });
  });

  it('private field canary: no private, system, or unknown field reaches the output', () => {
    const output = toPublicSetting(storedSettingWithCanaries());
    const text = JSON.stringify(output);

    for (const field of PRIVATE_FIELDS) {
      expect(text, `the value of "${field}" leaked`).not.toContain(`CANARY:${field}`);
      expect(output, `the key "${field}" leaked`).not.toHaveProperty(field);
    }
    expect(Object.keys(output).sort()).toEqual(PUBLIC_FIELDS);
  });

  it('shows no identifier and no time to a visitor', () => {
    const text = JSON.stringify(toPublicSetting(storedSetting()));

    expect(text).not.toContain(SETTING_ID.toHexString());
    expect(text).not.toContain(CREATED.toISOString());
    expect(text).not.toContain(UPDATED.toISOString());
    for (const key of ['_id', 'id', 'createdAt', 'updatedAt']) {
      expect(toPublicSetting(storedSetting())).not.toHaveProperty(key);
    }
  });

  it('copies only the named parts of a list entry', () => {
    const setting = {
      ...storedSetting(),
      professionalLinks: [
        { label: 'GitHub', address: 'https://github.com/example', _id: 'CANARY:link-id' },
      ],
      publicContactDetails: [{ label: 'Email', value: 'alex@example.com', visibility: 'CANARY' }],
    };

    const text = JSON.stringify(toPublicSetting(setting));

    expect(text).not.toContain('CANARY');
    expect(toPublicSetting(setting).professionalLinks).toEqual([
      { label: 'GitHub', address: 'https://github.com/example' },
    ]);
  });

  it('writes an empty optional field as null and an empty list as an empty list', () => {
    const output = toPublicSetting({
      ownerName: 'Alex Morgan',
      headline: 'Engineer',
      professionalLinks: [],
      publicContactDetails: [],
    });

    expect(output).toEqual({
      ownerName: 'Alex Morgan',
      headline: 'Engineer',
      homeIntroduction: null,
      aboutNarrative: null,
      professionalBackground: null,
      profileImage: null,
      availabilityStatement: null,
      professionalLinks: [],
      publicContactDetails: [],
      siteTitle: null,
      siteDescription: null,
      defaultShareImage: null,
    });
  });

  it('returns lists that are copies, so changing the output never changes the record', () => {
    const setting = storedSetting();

    const output = toPublicSetting(setting);
    output.professionalLinks.push({ label: 'Added', address: 'https://example.com' });
    output.professionalLinks[0]!.label = 'Changed';

    expect(setting.professionalLinks).toEqual([
      { label: 'GitHub', address: 'https://github.com/example' },
    ]);
  });
});

describe('the admin mapper (ADM-SET-01, ADM-SET-02)', () => {
  it('names the public fields plus the identifier and the two stored times', () => {
    expect(Object.keys(toAdminSetting(storedSetting())).sort()).toEqual(ADMIN_FIELDS);
  });

  it('writes the identifier as text and the times in ISO 8601 UTC', () => {
    const output = toAdminSetting(storedSetting());

    expect(output.id).toBe('000000000000000000000002');
    expect(output.createdAt).toBe('2026-12-01T08:00:00.000Z');
    expect(output.updatedAt).toBe('2026-12-14T09:30:00.000Z');
  });

  it('returns every public field with the same values as the public view', () => {
    const { id, createdAt, updatedAt, ...publicPart } = toAdminSetting(storedSetting());

    expect([id, createdAt, updatedAt]).toHaveLength(3);
    expect(publicPart).toEqual(toPublicSetting(storedSetting()));
  });

  it('private field canary: the private change list and every other private field stay out', () => {
    const output = toAdminSetting(storedSettingWithCanaries());
    const text = JSON.stringify(output);

    for (const field of PRIVATE_FIELDS) {
      expect(text, `the value of "${field}" leaked`).not.toContain(`CANARY:${field}`);
      expect(output, `the key "${field}" leaked`).not.toHaveProperty(field);
    }
    expect(Object.keys(output).sort()).toEqual(ADMIN_FIELDS);
  });

  it('does not return the database identifier under its database name', () => {
    expect(toAdminSetting(storedSetting())).not.toHaveProperty('_id');
  });
});
