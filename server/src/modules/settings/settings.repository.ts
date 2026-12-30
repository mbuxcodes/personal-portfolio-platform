import type { Types } from 'mongoose';
import { translateDataErrors } from '#database/data-errors';
import type { ImageFields } from '#database/embedded-image';
import { toPlainRecord, type PlainRecord } from '#database/plain-record';
import {
  SETTING_ID,
  SETTING_PUBLIC_FIELDS,
  SettingModel,
  type ContactDetailFields,
  type ContentArea,
  type ContentAreaChangeFields,
  type LinkFields,
  type SettingFields,
} from '#modules/settings/settings.model';

export type SettingRecord = PlainRecord<SettingFields, Types.ObjectId>;

/** The content areas whose last change is recorded. Services name an area with this type. */
export type { ContentArea } from '#modules/settings/settings.model';

/** What setup stores: the two required public fields, and any of the others. */
export interface NewSetting {
  ownerName: string;
  headline: string;
  homeIntroduction?: string;
  aboutNarrative?: string;
  professionalBackground?: string;
  profileImage?: ImageFields;
  availabilityStatement?: string;
  professionalLinks?: LinkFields[];
  publicContactDetails?: ContactDetailFields[];
  siteTitle?: string;
  siteDescription?: string;
  defaultShareImage?: ImageFields;
  contentAreaChanges?: ContentAreaChangeFields[];
}

/**
 * A change to the public fields. A field that is left out is not changed. `null` removes the value
 * of an optional field, because an optional field without a value holds nothing (DV-018). A list
 * is replaced as a whole. The private change list is not part of it: it changes only through
 * `recordAreaChange`.
 */
export interface SettingChanges {
  ownerName?: string;
  headline?: string;
  homeIntroduction?: string | null;
  aboutNarrative?: string | null;
  professionalBackground?: string | null;
  profileImage?: ImageFields | null;
  availabilityStatement?: string | null;
  professionalLinks?: LinkFields[];
  publicContactDetails?: ContactDetailFields[];
  siteTitle?: string | null;
  siteDescription?: string | null;
  defaultShareImage?: ImageFields | null;
}

const isPublicField = (field: string): boolean =>
  (SETTING_PUBLIC_FIELDS as readonly string[]).includes(field);

const toSettingRecord = (source: object): SettingRecord =>
  toPlainRecord<SettingFields, Types.ObjectId>(source);

/**
 * The thin repository of the single Setting record (`DATABASE_DESIGN.md` Section 6.9, TD-034). It
 * follows the repository convention of `plain-record.ts` and holds no business rule: the change
 * tracking service that decides when an area changed arrives in M7.1, and only the storage is here.
 *
 * There is exactly one Setting, so no operation needs an identifier. The record holds the private
 * change list: what visitors may see is decided by the mappers, never by this repository.
 */
export function createSettingRepository() {
  const theSetting = { _id: SETTING_ID };

  /** Sets the time of one existing entry. Moves it forward only, so the latest change wins. */
  const touchEntry = (area: ContentArea, at: Date) =>
    translateDataErrors(() =>
      SettingModel.updateOne(
        { ...theSetting, 'contentAreaChanges.area': area },
        { $max: { 'contentAreaChanges.$.lastChangedAt': at } },
        { runValidators: true },
      ),
    );

  return {
    /**
     * Stores the one Setting. A second call fails in the data layer: a duplicate key failure, which
     * is an `InternalError` because no client can cause it (the operations tool checks first).
     */
    async create(fields: NewSetting): Promise<SettingRecord> {
      const created = await translateDataErrors(() => SettingModel.create(fields));
      return toSettingRecord(created);
    },

    /**
     * Runs every rule of the schema on the given fields and stores nothing. A failure is the same
     * `ValidationFailedError` that `create` would throw. See `validateNew` of the User repository.
     */
    async validateNew(fields: NewSetting): Promise<void> {
      await translateDataErrors(() => new SettingModel(fields).validate());
    },

    /** Reads the Setting, or `null` before setup has created it. */
    async read(): Promise<SettingRecord | null> {
      const found = await translateDataErrors(() => SettingModel.findById(SETTING_ID).lean());
      return found === null ? null : toSettingRecord(found);
    },

    /**
     * Applies a change to the public fields and returns the Setting after it, or `null` when there
     * is no Setting. A field that is not public, such as the private change list, is a defect of
     * the caller and throws before anything is stored. The changed record is validated as a whole, so a rule that spans fields of an
     * embedded structure, such as the text alternative of an image, holds on a change too.
     */
    async update(changes: SettingChanges): Promise<SettingRecord | null> {
      return translateDataErrors(async () => {
        const document = await SettingModel.findById(SETTING_ID);
        if (document === null) return null;
        for (const [field, value] of Object.entries(changes)) {
          if (!isPublicField(field)) {
            throw new TypeError(`"${field}" is not a public field of the Setting`);
          }
          if (value !== undefined) document.set(field, value);
        }
        await document.save();
        return toSettingRecord(document);
      });
    },

    /**
     * Records that a content area changed at the given time. The area has one entry: it is
     * updated when it exists and added when it does not. Each write is atomic, so simultaneous
     * calls cannot add the same area twice. Returns whether the change was recorded, which is
     * `false` only when there is no Setting.
     */
    async recordAreaChange(area: ContentArea, at: Date): Promise<boolean> {
      if ((await touchEntry(area, at)).matchedCount === 1) return true;

      const added = await translateDataErrors(() =>
        SettingModel.updateOne(
          { ...theSetting, 'contentAreaChanges.area': { $ne: area } },
          { $push: { contentAreaChanges: { area, lastChangedAt: at } } },
          { runValidators: true },
        ),
      );
      if (added.matchedCount === 1) return true;

      // The entry appeared between the two writes (another call added it), or there is no Setting.
      return (await touchEntry(area, at)).matchedCount === 1;
    },
  };
}

export type SettingRepository = ReturnType<typeof createSettingRepository>;

export const settingRepository = createSettingRepository();
