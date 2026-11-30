import mongoose, { Schema, Types } from 'mongoose';
import {
  embeddedSchemaOptions,
  fixedIdentifier,
  LONG_TEXT_LIMIT,
  nullMeansAbsent,
  optionalText,
  requiredText,
  webAddressRule,
} from '#database/data-rules';
import { createImageSchema, type ImageFields } from '#database/embedded-image';
import { schemaOptions } from '#database/mongoose-conventions';

/**
 * The fixed identifier of the one Setting record (TD-034, DV-011). The data layer accepts no other
 * value, so a second Setting cannot exist.
 */
export const SETTING_ID = new Types.ObjectId('000000000000000000000002');

/** The content areas whose last change is recorded (`DATABASE_DESIGN.md` Section 6.9). */
export const CONTENT_AREAS = [
  'projects',
  'skills',
  'experience',
  'education',
  'certifications',
  'blog',
  'settings',
] as const;

export type ContentArea = (typeof CONTENT_AREAS)[number];

/** The Link structure of Section 6.0. */
export interface LinkFields {
  label: string;
  address: string;
}

/** The ContactDetail structure of Section 6.0. */
export interface ContactDetailFields {
  label: string;
  value: string;
}

/** One entry per content area, recording when it was last changed (private). */
export interface ContentAreaChangeFields {
  area: ContentArea;
  lastChangedAt: Date;
}

/** The public fields of Setting. Only these are ever shown to visitors. */
export interface SettingPublicFields {
  ownerName: string;
  headline: string;
  homeIntroduction?: string;
  aboutNarrative?: string;
  professionalBackground?: string;
  profileImage?: ImageFields;
  availabilityStatement?: string;
  professionalLinks: LinkFields[];
  publicContactDetails: ContactDetailFields[];
  siteTitle?: string;
  siteDescription?: string;
  defaultShareImage?: ImageFields;
}

/**
 * The names of the public fields, which are the only ones an update may change. The private change
 * list changes only through its own operation, and the identifier never changes.
 */
export const SETTING_PUBLIC_FIELDS = [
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
] as const satisfies readonly (keyof SettingPublicFields)[];

/** The Setting entity of Section 6.9. Common fields are added by the library. */
export interface SettingFields extends SettingPublicFields {
  /** Private. Never shown to visitors. */
  contentAreaChanges: ContentAreaChangeFields[];
}

// Limits in characters, from `DATABASE_DESIGN.md` Section 6.9 and `API_DESIGN.md` Section 7.9.
export const SETTING_LIMITS = {
  ownerName: 100,
  headline: 150,
  availabilityStatement: 200,
  siteTitle: 150,
  siteDescription: 300,
  linkLabel: 50,
  contactDetailLabel: 50,
  contactDetailValue: 200,
} as const;

// An entry with a missing or blank label, address, or value fails its own required rules, so a
// blank entry is never stored in either list (Section 6.9: no blank entries).
const linkSchema = new Schema<LinkFields>(
  {
    label: requiredText(SETTING_LIMITS.linkLabel),
    address: { ...requiredText(), validate: webAddressRule },
  },
  embeddedSchemaOptions(),
);

const contactDetailSchema = new Schema<ContactDetailFields>(
  {
    label: requiredText(SETTING_LIMITS.contactDetailLabel),
    value: requiredText(SETTING_LIMITS.contactDetailValue),
  },
  embeddedSchemaOptions(),
);

const contentAreaChangeSchema = new Schema<ContentAreaChangeFields>(
  {
    area: { type: String, required: true, enum: CONTENT_AREAS },
    lastChangedAt: { type: Date, required: true },
  },
  embeddedSchemaOptions(),
);

/** One entry per content area: the same area cannot appear twice. */
const hasOneEntryPerArea = (entries: readonly ContentAreaChangeFields[]): boolean =>
  new Set(entries.map((entry) => entry.area)).size === entries.length;

const imageSchema = createImageSchema();

const settingSchema = new Schema<SettingFields & { _id: Types.ObjectId }>(
  {
    _id: fixedIdentifier(SETTING_ID),

    // Public fields. DV-001 required, DV-003 limits, DV-018 optional means no value.
    ownerName: requiredText(SETTING_LIMITS.ownerName),
    headline: requiredText(SETTING_LIMITS.headline),
    homeIntroduction: optionalText(LONG_TEXT_LIMIT),
    aboutNarrative: optionalText(LONG_TEXT_LIMIT),
    professionalBackground: optionalText(LONG_TEXT_LIMIT),
    profileImage: { type: imageSchema, set: nullMeansAbsent },
    availabilityStatement: optionalText(SETTING_LIMITS.availabilityStatement),
    professionalLinks: { type: [linkSchema], default: [] },
    publicContactDetails: { type: [contactDetailSchema], default: [] },
    siteTitle: optionalText(SETTING_LIMITS.siteTitle),
    siteDescription: optionalText(SETTING_LIMITS.siteDescription),
    defaultShareImage: { type: imageSchema, set: nullMeansAbsent },

    // Private. The list always exists. It starts empty: which areas have entries is the change
    // tracking service's concern (M7.1), and only the storage is defined here.
    contentAreaChanges: {
      type: [contentAreaChangeSchema],
      required: true,
      default: [],
      validate: { validator: hasOneEntryPerArea, type: 'DUPLICATE' },
    },
  },
  schemaOptions(),
);

export const SettingModel = mongoose.model('Setting', settingSchema);
