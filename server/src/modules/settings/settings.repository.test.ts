import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import type { ImageFields } from '#database/embedded-image';
import { InternalError, ValidationFailedError, type ErrorDetail } from '#utils/application-error';
import {
  CONTENT_AREAS,
  SETTING_ID,
  SETTING_LIMITS,
  SettingModel,
} from '#modules/settings/settings.model';
import {
  createSettingRepository,
  type NewSetting,
  type SettingChanges,
} from '#modules/settings/settings.repository';
import { useTestDatabase } from '../../../test/database-harness.js';

/**
 * Data rules of the Setting entity (`DATABASE_DESIGN.md` Section 6.9, TD-034), against a real
 * database engine. The DV rules that apply to Setting are:
 *
 * - DV-001 required fields, DV-003 length limits, DV-004 fixed choices (content areas)
 * - DV-006 valid web addresses, DV-011 a single Setting, DV-013 images
 * - DV-014 list rules (no blank entries, one change entry per area), DV-018 empty optional values
 * - DV-019 trimmed text
 *
 * The rules of embedded structures (Image, Link, ContactDetail) are tested here, through the
 * record that holds them. DV-002, 005, 007 to 010, 012, 015 to 017, and 020 concern other
 * entities.
 */
useTestDatabase();

const repository = createSettingRepository();

const newSetting = (overrides: Partial<NewSetting> = {}): NewSetting => ({
  ownerName: 'Alex Morgan',
  headline: 'Full Stack Engineer',
  ...overrides,
});

const image = (overrides: Partial<ImageFields> = {}): ImageFields => ({
  assetId: 'portfolio/settings/profile-1',
  assetAddress: 'https://images.example.com/profile-1.webp',
  textAlternative: 'Alex Morgan smiling at a desk',
  isDecorative: false,
  ...overrides,
});

const failureOf = (operation: Promise<unknown>): Promise<unknown> =>
  operation.then(
    () => {
      throw new Error('The operation was expected to fail, and it succeeded');
    },
    (error: unknown) => error,
  );

const detailsOf = (failure: unknown): ErrorDetail[] => {
  expect(failure).toBeInstanceOf(ValidationFailedError);
  return [...((failure as ValidationFailedError).details ?? [])];
};

/** The stored document exactly as the database holds it, with nothing hidden by the library. */
const storedSetting = () => SettingModel.collection.findOne({});

const at = (minutes: number) => new Date(Date.UTC(2026, 5, 1, 10, minutes));

describe('Setting: creation and defaults', () => {
  it('stores the Setting under the fixed identifier, with defaults, as plain data', async () => {
    const record = await repository.create(newSetting());

    expect(record._id).toBeInstanceOf(mongoose.Types.ObjectId);
    expect(record._id.equals(SETTING_ID)).toBe(true);
    expect(record).toMatchObject({
      ownerName: 'Alex Morgan',
      headline: 'Full Stack Engineer',
      professionalLinks: [],
      publicContactDetails: [],
      contentAreaChanges: [],
    });
    expect(record.createdAt).toBeInstanceOf(Date);
    expect(record.updatedAt).toBeInstanceOf(Date);
    expect(record).not.toHaveProperty('__v');
    expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
    expect(record).not.toBeInstanceOf(mongoose.Document);
  });

  it('stores every public field and the private change list', async () => {
    const fields = newSetting({
      homeIntroduction: 'Hello.',
      aboutNarrative: 'About me.',
      professionalBackground: 'Ten years of work.',
      profileImage: image(),
      availabilityStatement: 'Available from March.',
      professionalLinks: [{ label: 'GitHub', address: 'https://github.com/alexmorgan' }],
      publicContactDetails: [{ label: 'Email', value: 'alex@example.com' }],
      siteTitle: 'Alex Morgan, Full Stack Engineer',
      siteDescription: 'The portfolio of Alex Morgan.',
      defaultShareImage: image({ assetId: 'portfolio/settings/share-1' }),
      contentAreaChanges: [{ area: 'projects', lastChangedAt: at(0) }],
    });

    const record = await repository.create(fields);

    expect(record).toMatchObject(fields);
    expect(record.profileImage).not.toHaveProperty('_id');
    expect(record.professionalLinks[0]).not.toHaveProperty('_id');
    await expect(repository.read()).resolves.toMatchObject(fields);
  });

  it('removes surrounding spaces from every text field before storage (DV-019)', async () => {
    const record = await repository.create(
      newSetting({
        ownerName: '  Alex Morgan  ',
        headline: ' Engineer ',
        homeIntroduction: '  Hello.  ',
        siteTitle: '  Title  ',
        professionalLinks: [{ label: '  GitHub  ', address: 'https://github.com/alex' }],
        publicContactDetails: [{ label: ' Email ', value: ' alex@example.com ' }],
        profileImage: image({
          assetId: ' id ',
          textAlternative: '  A person  ',
        }),
      }),
    );

    expect(record).toMatchObject({
      ownerName: 'Alex Morgan',
      headline: 'Engineer',
      homeIntroduction: 'Hello.',
      siteTitle: 'Title',
      professionalLinks: [{ label: 'GitHub' }],
      publicContactDetails: [{ label: 'Email', value: 'alex@example.com' }],
      profileImage: { assetId: 'id', textAlternative: 'A person' },
    });
  });
});

describe('Setting: required fields (DV-001)', () => {
  it.each(['ownerName', 'headline'] as const)('rejects a Setting without %s', async (field) => {
    const fields: Partial<NewSetting> = newSetting();
    delete fields[field];

    const failure = await failureOf(repository.create(fields as NewSetting));

    expect(detailsOf(failure)).toMatchObject([{ field, code: 'REQUIRED' }]);
    await expect(SettingModel.countDocuments()).resolves.toBe(0);
  });

  it.each(['ownerName', 'headline'] as const)(
    'rejects a Setting whose %s is empty or only blank characters',
    async (field) => {
      for (const blank of ['', '   ', '\t\n ']) {
        const failure = await failureOf(repository.create(newSetting({ [field]: blank })));

        expect(detailsOf(failure)).toMatchObject([{ field, code: 'REQUIRED' }]);
      }
      await expect(SettingModel.countDocuments()).resolves.toBe(0);
    },
  );

  it('reports every missing required field at its own field', async () => {
    const failure = await failureOf(repository.create({} as NewSetting));

    expect(
      detailsOf(failure)
        .map(({ field, code }) => `${field}:${code}`)
        .sort(),
    ).toEqual(['headline:REQUIRED', 'ownerName:REQUIRED']);
  });

  it.each(['ownerName', 'headline'] as const)(
    'does not let a change blank or remove %s',
    async (field) => {
      await repository.create(newSetting());

      const blank = await failureOf(repository.update({ [field]: '   ' }));
      const removed = await failureOf(repository.update({ [field]: null } as SettingChanges));

      expect(detailsOf(blank)).toMatchObject([{ field, code: 'REQUIRED' }]);
      expect(detailsOf(removed)).toMatchObject([{ field, code: 'REQUIRED' }]);
      await expect(storedSetting()).resolves.toMatchObject({
        ownerName: 'Alex Morgan',
        headline: 'Full Stack Engineer',
      });
    },
  );
});

describe('Setting: length limits (DV-003)', () => {
  const longText = 20_000;
  const limits = [
    ['ownerName', SETTING_LIMITS.ownerName],
    ['headline', SETTING_LIMITS.headline],
    ['availabilityStatement', SETTING_LIMITS.availabilityStatement],
    ['siteTitle', SETTING_LIMITS.siteTitle],
    ['siteDescription', SETTING_LIMITS.siteDescription],
    ['homeIntroduction', longText],
    ['aboutNarrative', longText],
    ['professionalBackground', longText],
  ] as const;

  it.each(limits)('accepts %s at its limit of %i characters', async (field, limit) => {
    const record = await repository.create(newSetting({ [field]: 'x'.repeat(limit) }));

    expect(record[field]).toHaveLength(limit);
  });

  it.each(limits)('rejects %s above its limit of %i characters', async (field, limit) => {
    const failure = await failureOf(
      repository.create(newSetting({ [field]: 'x'.repeat(limit + 1) })),
    );

    expect(detailsOf(failure)).toMatchObject([{ field, code: 'TOO_LONG' }]);
    await expect(SettingModel.countDocuments()).resolves.toBe(0);
  });

  it('counts the limit after surrounding spaces are removed', async () => {
    const record = await repository.create(
      newSetting({ ownerName: ` ${'x'.repeat(SETTING_LIMITS.ownerName)} ` }),
    );

    expect(record.ownerName).toHaveLength(SETTING_LIMITS.ownerName);
  });

  it('holds on a change as well as on creation', async () => {
    await repository.create(newSetting());

    const failure = await failureOf(
      repository.update({ headline: 'x'.repeat(SETTING_LIMITS.headline + 1) }),
    );

    expect(detailsOf(failure)).toMatchObject([{ field: 'headline', code: 'TOO_LONG' }]);
    await expect(storedSetting()).resolves.toMatchObject({ headline: 'Full Stack Engineer' });
  });
});

describe('Setting: empty optional values (DV-018)', () => {
  const optionalFields = [
    'homeIntroduction',
    'aboutNarrative',
    'professionalBackground',
    'availabilityStatement',
    'siteTitle',
    'siteDescription',
  ] as const;

  it.each(optionalFields)('does not store %s as an empty or blank text', async (field) => {
    for (const blank of ['', '   ']) {
      const failure = await failureOf(repository.create(newSetting({ [field]: blank })));

      expect(detailsOf(failure)).toMatchObject([{ field, code: 'TOO_SHORT' }]);
    }
    await expect(SettingModel.countDocuments()).resolves.toBe(0);
  });

  it.each(optionalFields)('holds nothing for %s when it is given as nothing', async (field) => {
    await repository.create(newSetting({ [field]: null } as unknown as Partial<NewSetting>));

    const stored = await storedSetting();
    expect(stored).not.toHaveProperty(field);
  });

  it.each(optionalFields)('removes %s when a change gives it as null', async (field) => {
    await repository.create(newSetting({ [field]: 'Some text' }));

    const record = await repository.update({ [field]: null });

    expect(record).not.toHaveProperty(field);
    await expect(storedSetting()).resolves.not.toHaveProperty(field);
    await expect(storedSetting()).resolves.toMatchObject({ ownerName: 'Alex Morgan' });
  });

  it('removes an image when a change gives it as null', async () => {
    await repository.create(newSetting({ profileImage: image(), defaultShareImage: image() }));

    const record = await repository.update({ profileImage: null });

    expect(record).not.toHaveProperty('profileImage');
    expect(record).toHaveProperty('defaultShareImage');
    const stored = await storedSetting();
    expect(stored).not.toHaveProperty('profileImage');
    expect(stored).toHaveProperty('defaultShareImage');
  });
});

describe('Setting: web addresses (DV-006)', () => {
  const invalidAddresses = [
    'example.com',
    'www.example.com',
    '//example.com',
    'https://',
    'javascript:alert(1)',
    'mailto:alex@example.com',
    'ftp://example.com',
    'https://exa mple.com',
  ];

  it.each(invalidAddresses)('rejects the link address %j', async (address) => {
    const failure = await failureOf(
      repository.create(newSetting({ professionalLinks: [{ label: 'Site', address }] })),
    );

    expect(detailsOf(failure)).toMatchObject([
      { field: 'professionalLinks[0].address', code: 'INVALID_URL' },
    ]);
    await expect(SettingModel.countDocuments()).resolves.toBe(0);
  });

  it.each(invalidAddresses)('rejects the image address %j', async (assetAddress) => {
    const failure = await failureOf(
      repository.create(newSetting({ profileImage: image({ assetAddress }) })),
    );

    expect(detailsOf(failure)).toMatchObject([
      { field: 'profileImage.assetAddress', code: 'INVALID_URL' },
    ]);
  });

  it('accepts complete web addresses', async () => {
    const record = await repository.create(
      newSetting({
        professionalLinks: [
          { label: 'Secure', address: 'https://example.com/profile?tab=work#top' },
          { label: 'Plain', address: 'http://example.com' },
        ],
      }),
    );

    expect(record.professionalLinks).toHaveLength(2);
  });

  it('holds on a change as well as on creation', async () => {
    await repository.create(newSetting());

    const failure = await failureOf(
      repository.update({ professionalLinks: [{ label: 'Site', address: 'not an address' }] }),
    );

    expect(detailsOf(failure)).toMatchObject([
      { field: 'professionalLinks[0].address', code: 'INVALID_URL' },
    ]);
    await expect(storedSetting()).resolves.toMatchObject({ professionalLinks: [] });
  });
});

describe('Setting: links and contact details (DV-001, DV-003, DV-014)', () => {
  it.each([
    [{ label: '', address: 'https://example.com' }, 'professionalLinks[0].label'],
    [{ label: '   ', address: 'https://example.com' }, 'professionalLinks[0].label'],
    [{ label: 'Site', address: '' }, 'professionalLinks[0].address'],
    [{ label: 'Site', address: '   ' }, 'professionalLinks[0].address'],
    [{ label: '', address: '' }, 'professionalLinks[0].label'],
  ])('does not store the blank link %j', async (link, field) => {
    const failure = await failureOf(repository.create(newSetting({ professionalLinks: [link] })));

    expect(detailsOf(failure).map((detail) => detail.field)).toContain(field);
    expect(detailsOf(failure).every((detail) => detail.code === 'REQUIRED')).toBe(true);
    await expect(SettingModel.countDocuments()).resolves.toBe(0);
  });

  it('does not store a link that is missing its fields', async () => {
    const failure = await failureOf(
      repository.create(newSetting({ professionalLinks: [{}] as never })),
    );

    expect(
      detailsOf(failure)
        .map(({ field, code }) => `${field}:${code}`)
        .sort(),
    ).toEqual(['professionalLinks[0].address:REQUIRED', 'professionalLinks[0].label:REQUIRED']);
  });

  it.each([
    [{ label: '', value: 'alex@example.com' }, 'publicContactDetails[0].label'],
    [{ label: 'Email', value: '' }, 'publicContactDetails[0].value'],
    [{ label: '   ', value: '   ' }, 'publicContactDetails[0].label'],
  ])('does not store the blank contact detail %j', async (detail, field) => {
    const failure = await failureOf(
      repository.create(newSetting({ publicContactDetails: [detail] })),
    );

    expect(detailsOf(failure).map((item) => item.field)).toContain(field);
    await expect(SettingModel.countDocuments()).resolves.toBe(0);
  });

  it('reports the position of the entry that is wrong', async () => {
    const failure = await failureOf(
      repository.create(
        newSetting({
          professionalLinks: [
            { label: 'GitHub', address: 'https://github.com/alex' },
            { label: 'Site', address: 'nope' },
            { label: '', address: 'https://example.com' },
          ],
        }),
      ),
    );

    expect(
      detailsOf(failure)
        .map(({ field, code }) => `${field}:${code}`)
        .sort(),
    ).toEqual(['professionalLinks[1].address:INVALID_URL', 'professionalLinks[2].label:REQUIRED']);
  });

  it('limits a link label to 50 characters', async () => {
    const atLimit = 'x'.repeat(SETTING_LIMITS.linkLabel);
    await expect(
      repository.create(
        newSetting({ professionalLinks: [{ label: atLimit, address: 'https://example.com' }] }),
      ),
    ).resolves.toMatchObject({ professionalLinks: [{ label: atLimit }] });
    await SettingModel.deleteMany({});

    const failure = await failureOf(
      repository.create(
        newSetting({
          professionalLinks: [{ label: `${atLimit}x`, address: 'https://example.com' }],
        }),
      ),
    );

    expect(detailsOf(failure)).toMatchObject([
      { field: 'professionalLinks[0].label', code: 'TOO_LONG' },
    ]);
  });

  it('limits a contact detail label to 50 characters and its value to 200', async () => {
    const label = 'x'.repeat(SETTING_LIMITS.contactDetailLabel);
    const value = 'y'.repeat(SETTING_LIMITS.contactDetailValue);
    await expect(
      repository.create(newSetting({ publicContactDetails: [{ label, value }] })),
    ).resolves.toMatchObject({ publicContactDetails: [{ label, value }] });
    await SettingModel.deleteMany({});

    const failure = await failureOf(
      repository.create(
        newSetting({ publicContactDetails: [{ label: `${label}x`, value: `${value}y` }] }),
      ),
    );

    expect(
      detailsOf(failure)
        .map(({ field, code }) => `${field}:${code}`)
        .sort(),
    ).toEqual(['publicContactDetails[0].label:TOO_LONG', 'publicContactDetails[0].value:TOO_LONG']);
  });

  it('replaces a list as a whole on a change, and empties it with an empty list', async () => {
    await repository.create(
      newSetting({
        professionalLinks: [
          { label: 'GitHub', address: 'https://github.com/alex' },
          { label: 'Site', address: 'https://example.com' },
        ],
      }),
    );

    const replaced = await repository.update({
      professionalLinks: [{ label: 'LinkedIn', address: 'https://linkedin.com/in/alex' }],
    });
    const emptied = await repository.update({ professionalLinks: [] });

    expect(replaced?.professionalLinks).toEqual([
      { label: 'LinkedIn', address: 'https://linkedin.com/in/alex' },
    ]);
    expect(emptied?.professionalLinks).toEqual([]);
  });

  it('does not limit the number of entries, because the design states no size', async () => {
    const links = Array.from({ length: 40 }, (_, index) => ({
      label: `Link ${index}`,
      address: `https://example.com/${index}`,
    }));

    const record = await repository.create(newSetting({ professionalLinks: links }));

    expect(record.professionalLinks).toHaveLength(40);
  });
});

describe('Setting: embedded images (DV-013, DV-003)', () => {
  it.each(['assetId', 'assetAddress'] as const)(
    'requires %s, and rejects it blank',
    async (field) => {
      const missing = { ...image() } as Partial<ImageFields>;
      delete missing[field];

      for (const candidate of [missing, image({ [field]: '' }), image({ [field]: '   ' })]) {
        const failure = await failureOf(
          repository.create(newSetting({ profileImage: candidate as ImageFields })),
        );

        expect(detailsOf(failure)).toMatchObject([
          { field: `profileImage.${field}`, code: 'REQUIRED' },
        ]);
      }
      await expect(SettingModel.countDocuments()).resolves.toBe(0);
    },
  );

  it('requires a text alternative unless the image is decorative', async () => {
    const withoutText = image();
    delete withoutText.textAlternative;

    for (const candidate of [withoutText, image({ textAlternative: '   ' })]) {
      const failure = await failureOf(repository.create(newSetting({ profileImage: candidate })));

      expect(detailsOf(failure)).toMatchObject([
        { field: 'profileImage.textAlternative', code: 'REQUIRED' },
      ]);
    }
    await expect(SettingModel.countDocuments()).resolves.toBe(0);
  });

  it('stores a decorative image without a text alternative', async () => {
    const decorative = image({ isDecorative: true });
    delete decorative.textAlternative;

    const record = await repository.create(newSetting({ defaultShareImage: decorative }));

    expect(record.defaultShareImage).toEqual({
      assetId: decorative.assetId,
      assetAddress: decorative.assetAddress,
      isDecorative: true,
    });
  });

  it('treats an image as not decorative unless it says so', async () => {
    const unmarked = image();
    delete (unmarked as Partial<ImageFields>).isDecorative;

    const record = await repository.create(newSetting({ profileImage: unmarked as ImageFields }));

    expect(record.profileImage?.isDecorative).toBe(false);
  });

  it('limits the text alternative to 200 characters', async () => {
    const atLimit = 'x'.repeat(200);
    await expect(
      repository.create(newSetting({ profileImage: image({ textAlternative: atLimit }) })),
    ).resolves.toMatchObject({ profileImage: { textAlternative: atLimit } });
    await SettingModel.deleteMany({});

    const failure = await failureOf(
      repository.create(newSetting({ profileImage: image({ textAlternative: `${atLimit}x` }) })),
    );

    expect(detailsOf(failure)).toMatchObject([
      { field: 'profileImage.textAlternative', code: 'TOO_LONG' },
    ]);
  });

  it('applies the same rules to the default share image', async () => {
    const failure = await failureOf(
      repository.create(
        newSetting({
          defaultShareImage: image({ assetAddress: 'nope', textAlternative: 'x'.repeat(201) }),
        }),
      ),
    );

    expect(
      detailsOf(failure)
        .map(({ field, code }) => `${field}:${code}`)
        .sort(),
    ).toEqual([
      'defaultShareImage.assetAddress:INVALID_URL',
      'defaultShareImage.textAlternative:TOO_LONG',
    ]);
  });

  it('applies the rules when the whole image is replaced by a change', async () => {
    await repository.create(newSetting({ profileImage: image() }));
    const withoutText = image({ assetId: 'portfolio/settings/profile-2' });
    delete withoutText.textAlternative;

    const failure = await failureOf(repository.update({ profileImage: withoutText }));

    expect(detailsOf(failure)).toMatchObject([
      { field: 'profileImage.textAlternative', code: 'REQUIRED' },
    ]);
    await expect(storedSetting()).resolves.toMatchObject({
      profileImage: { assetId: 'portfolio/settings/profile-1' },
    });

    const decorative = { ...withoutText, isDecorative: true };
    await expect(repository.update({ profileImage: decorative })).resolves.toMatchObject({
      profileImage: { assetId: 'portfolio/settings/profile-2', isDecorative: true },
    });
  });

  it('does not store a field that an image does not have', async () => {
    const failure = await failureOf(
      repository.create(newSetting({ profileImage: { ...image(), isCover: true } as never })),
    );

    expect(detailsOf(failure)).toMatchObject([{ field: 'profileImage' }]);
    await expect(SettingModel.countDocuments()).resolves.toBe(0);
  });
});

describe('Setting: the private change list (DV-004, DV-014)', () => {
  it('has an entry for no area until one is recorded', async () => {
    const record = await repository.create(newSetting());

    expect(record.contentAreaChanges).toEqual([]);
  });

  it.each(CONTENT_AREAS)('accepts the content area %s', async (area) => {
    const record = await repository.create(
      newSetting({ contentAreaChanges: [{ area, lastChangedAt: at(0) }] }),
    );

    expect(record.contentAreaChanges).toEqual([{ area, lastChangedAt: at(0) }]);
  });

  it('rejects an area that is not one of the content areas', async () => {
    const failure = await failureOf(
      repository.create(
        newSetting({ contentAreaChanges: [{ area: 'messages' as never, lastChangedAt: at(0) }] }),
      ),
    );

    expect(detailsOf(failure)).toMatchObject([
      { field: 'contentAreaChanges[0].area', code: 'NOT_ALLOWED_VALUE' },
    ]);
  });

  it('requires an area and a time in every entry', async () => {
    const failure = await failureOf(
      repository.create(newSetting({ contentAreaChanges: [{}] as never })),
    );

    expect(
      detailsOf(failure)
        .map(({ field, code }) => `${field}:${code}`)
        .sort(),
    ).toEqual([
      'contentAreaChanges[0].area:REQUIRED',
      'contentAreaChanges[0].lastChangedAt:REQUIRED',
    ]);
  });

  it('keeps one entry per area: the same area cannot be listed twice', async () => {
    const failure = await failureOf(
      repository.create(
        newSetting({
          contentAreaChanges: [
            { area: 'blog', lastChangedAt: at(0) },
            { area: 'blog', lastChangedAt: at(5) },
          ],
        }),
      ),
    );

    expect(detailsOf(failure)).toMatchObject([{ field: 'contentAreaChanges', code: 'DUPLICATE' }]);
    await expect(SettingModel.countDocuments()).resolves.toBe(0);
  });

  it('cannot be changed by an update of the public fields, nor can the identifier', async () => {
    await repository.create(newSetting());
    await repository.recordAreaChange('projects', at(0));

    for (const forbidden of [
      { contentAreaChanges: [] },
      { _id: new mongoose.Types.ObjectId() },
      { createdAt: new Date(0) },
    ]) {
      const failure = await failureOf(repository.update(forbidden as unknown as SettingChanges));

      expect(failure).toBeInstanceOf(TypeError);
      expect((failure as TypeError).message).toMatch(/is not a public field of the Setting/);
    }
    await expect(repository.read()).resolves.toMatchObject({
      contentAreaChanges: [{ area: 'projects', lastChangedAt: at(0) }],
    });
  });
});

describe('Setting: only one Setting exists (DV-011, TD-034)', () => {
  it('rejects a second Setting', async () => {
    await repository.create(newSetting());

    const failure = await failureOf(
      repository.create(newSetting({ ownerName: 'Someone Else', headline: 'Designer' })),
    );

    expect(failure).toBeInstanceOf(InternalError);
    expect((failure as InternalError).status).toBe(500);
    await expect(SettingModel.countDocuments()).resolves.toBe(1);
    await expect(storedSetting()).resolves.toMatchObject({ ownerName: 'Alex Morgan' });
  });

  it('names the identifier in the failure and never a stored value', async () => {
    await repository.create(newSetting());

    const failure = await failureOf(
      repository.create(newSetting({ ownerName: 'Someone Else', headline: 'Designer' })),
    );

    const cause = (failure as InternalError).cause as Error;
    expect(cause.message).toBe('Unique index violated on id');
    expect(cause.message).not.toContain('Alex');
  });

  it('rejects a Setting with any identifier but the fixed one', async () => {
    const failure = await failureOf(
      SettingModel.create({ ...newSetting(), _id: new mongoose.Types.ObjectId() }),
    );

    expect(failure).toBeInstanceOf(mongoose.Error.ValidationError);
    expect((failure as mongoose.Error.ValidationError).errors._id?.kind).toBe('NOT_ALLOWED_VALUE');
    await expect(SettingModel.countDocuments()).resolves.toBe(0);
  });

  it('lets exactly one of several simultaneous creations succeed', async () => {
    const attempts = await Promise.allSettled(
      Array.from({ length: 8 }, (_, index) =>
        repository.create(newSetting({ ownerName: `Owner ${index}` })),
      ),
    );

    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
    await expect(SettingModel.countDocuments()).resolves.toBe(1);
  });
});

describe('Setting repository: read', () => {
  it('reads the Setting as plain data', async () => {
    await repository.create(newSetting({ siteTitle: 'My portfolio' }));

    const record = await repository.read();

    expect(record).toMatchObject({ ownerName: 'Alex Morgan', siteTitle: 'My portfolio' });
    expect(record?._id.equals(SETTING_ID)).toBe(true);
    expect(record).not.toHaveProperty('__v');
    expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
  });

  it('returns null, not an error, before setup has created the Setting', async () => {
    await expect(repository.read()).resolves.toBeNull();
  });
});

describe('Setting repository: update', () => {
  it('changes only the fields it is given', async () => {
    const created = await repository.create(
      newSetting({
        siteTitle: 'Title',
        professionalLinks: [{ label: 'A', address: 'https://a.example.com' }],
      }),
    );

    const record = await repository.update({
      headline: 'Staff Engineer',
      siteDescription: 'About',
    });

    expect(record).toMatchObject({
      ownerName: 'Alex Morgan',
      headline: 'Staff Engineer',
      siteTitle: 'Title',
      siteDescription: 'About',
      professionalLinks: [{ label: 'A', address: 'https://a.example.com' }],
    });
    expect(record?.createdAt).toEqual(created.createdAt);
    await expect(storedSetting()).resolves.toMatchObject({ headline: 'Staff Engineer' });
  });

  it('leaves a field that is left out, or given as undefined, as it was', async () => {
    await repository.create(newSetting({ siteTitle: 'Title' }));

    const record = await repository.update({ siteTitle: undefined, headline: 'New headline' });

    expect(record).toMatchObject({ siteTitle: 'Title', headline: 'New headline' });
  });

  it('moves the updated time forward and keeps the created time', async () => {
    const created = await repository.create(newSetting());
    await new Promise((resolve) => setTimeout(resolve, 15));

    const record = await repository.update({ headline: 'Changed' });

    expect(record?.createdAt).toEqual(created.createdAt);
    expect(record!.updatedAt.getTime()).toBeGreaterThan(created.updatedAt.getTime());
  });

  it('keeps the private change list as it is', async () => {
    await repository.create(newSetting());
    await repository.recordAreaChange('projects', at(0));

    const record = await repository.update({ headline: 'Changed' });

    expect(record?.contentAreaChanges).toEqual([{ area: 'projects', lastChangedAt: at(0) }]);
  });

  it('does not change a field the Setting does not have', async () => {
    await repository.create(newSetting());

    const failure = await failureOf(
      repository.update({ unknownField: 'x' } as unknown as SettingChanges),
    );

    expect(failure).toBeInstanceOf(TypeError);
    await expect(storedSetting()).resolves.not.toHaveProperty('unknownField');
  });

  it('returns null, and creates nothing, when there is no Setting', async () => {
    await expect(repository.update({ headline: 'Changed' })).resolves.toBeNull();
    await expect(SettingModel.countDocuments()).resolves.toBe(0);
  });
});

describe('Setting repository: record area change', () => {
  it('adds an entry for an area that has none', async () => {
    await repository.create(newSetting());

    const recorded = await repository.recordAreaChange('projects', at(0));

    expect(recorded).toBe(true);
    await expect(repository.read()).resolves.toMatchObject({
      contentAreaChanges: [{ area: 'projects', lastChangedAt: at(0) }],
    });
  });

  it('moves the time of an area that has an entry, without adding a second one', async () => {
    await repository.create(newSetting());
    await repository.recordAreaChange('projects', at(0));
    await repository.recordAreaChange('skills', at(1));

    await repository.recordAreaChange('projects', at(10));

    const record = await repository.read();
    expect(record?.contentAreaChanges).toHaveLength(2);
    expect(record?.contentAreaChanges).toEqual(
      expect.arrayContaining([
        { area: 'projects', lastChangedAt: at(10) },
        { area: 'skills', lastChangedAt: at(1) },
      ]),
    );
  });

  it('keeps the latest time when an earlier change is recorded after a later one', async () => {
    await repository.create(newSetting());
    await repository.recordAreaChange('blog', at(30));

    await repository.recordAreaChange('blog', at(5));

    await expect(repository.read()).resolves.toMatchObject({
      contentAreaChanges: [{ area: 'blog', lastChangedAt: at(30) }],
    });
  });

  it('records every content area, once each', async () => {
    await repository.create(newSetting());

    for (const [index, area] of CONTENT_AREAS.entries()) {
      await repository.recordAreaChange(area, at(index));
      await repository.recordAreaChange(area, at(index + 20));
    }

    const record = await repository.read();
    expect(record?.contentAreaChanges.map((entry) => entry.area).sort()).toEqual(
      [...CONTENT_AREAS].sort(),
    );
  });

  it('never adds the same area twice under simultaneous changes', async () => {
    await repository.create(newSetting());

    await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        repository.recordAreaChange('experience', at(index)),
      ),
    );

    const record = await repository.read();
    expect(record?.contentAreaChanges).toHaveLength(1);
    expect(record?.contentAreaChanges[0]).toMatchObject({
      area: 'experience',
      lastChangedAt: at(11),
    });
  });

  it('rejects an area that is not a content area, and stores nothing', async () => {
    await repository.create(newSetting());

    const failure = await failureOf(repository.recordAreaChange('messages' as never, at(0)));

    expect(failure).toBeInstanceOf(ValidationFailedError);
    await expect(repository.read()).resolves.toMatchObject({ contentAreaChanges: [] });
  });

  it('records the change without touching the public fields', async () => {
    await repository.create(newSetting({ siteTitle: 'Title' }));

    await repository.recordAreaChange('skills', at(0));

    await expect(repository.read()).resolves.toMatchObject({
      ownerName: 'Alex Morgan',
      headline: 'Full Stack Engineer',
      siteTitle: 'Title',
    });
  });

  it('reports false, and creates nothing, when there is no Setting', async () => {
    await expect(repository.recordAreaChange('projects', at(0))).resolves.toBe(false);
    await expect(SettingModel.countDocuments()).resolves.toBe(0);
  });
});

describe('Setting repository: validate new fields (M4.4)', () => {
  it('stores nothing, whether the fields are valid or not', async () => {
    await repository.validateNew({ ownerName: 'Alex Morgan', headline: 'Full Stack Engineer' });
    await repository.validateNew({ ownerName: '', headline: '' }).catch(() => undefined);

    await expect(SettingModel.countDocuments()).resolves.toBe(0);
  });

  it('applies the rules of creation and names each field, as creation would', async () => {
    const failure = await repository
      .validateNew({ ownerName: ' ', headline: 'x'.repeat(151) })
      .then(
        () => {
          throw new Error('The operation was expected to fail, and it succeeded');
        },
        (error: unknown) => error,
      );

    expect(failure).toBeInstanceOf(ValidationFailedError);
    expect(
      [...((failure as ValidationFailedError).details ?? [])].map(({ field, code }) => ({
        field,
        code,
      })),
    ).toEqual(
      expect.arrayContaining([
        { field: 'ownerName', code: 'REQUIRED' },
        { field: 'headline', code: 'TOO_LONG' },
      ]),
    );
  });
});
