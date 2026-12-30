import { mapItems, type Mapper } from '#utils/mapper';

/** A professional link as stored, and as both views show it (`API_DESIGN.md` Section 6.1). */
interface LinkSource {
  readonly label: string;
  readonly address: string;
}

/** A contact detail as stored, and as both views show it. */
interface ContactDetailSource {
  readonly label: string;
  readonly value: string;
}

/**
 * What the public mapper reads from the stored Setting: the public fields and nothing else. A
 * mapper cannot import the model (ARCHITECTURE_DESIGN.md Section 7.2), so the shape is written out
 * here. The stored record has more fields than these, such as the private change list, and this
 * type does not name them on purpose: the mapper could not read them even by mistake.
 */
export interface PublicSettingSource {
  readonly ownerName: string;
  readonly headline: string;
  readonly homeIntroduction?: string;
  readonly aboutNarrative?: string;
  readonly professionalBackground?: string;
  readonly availabilityStatement?: string;
  readonly professionalLinks: readonly LinkSource[];
  readonly publicContactDetails: readonly ContactDetailSource[];
  readonly siteTitle?: string;
  readonly siteDescription?: string;
}

/** What the admin mapper reads: the public fields, the identifier, and the two stored times. */
export interface AdminSettingSource extends PublicSettingSource {
  readonly _id: { toString(): string };
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** PUB-SET-01 (`API_DESIGN.md` Section 6.1). An empty optional field is `null`. */
export interface PublicSettingView {
  ownerName: string;
  headline: string;
  homeIntroduction: string | null;
  aboutNarrative: string | null;
  professionalBackground: string | null;
  /** The profile image arrives with the image endpoints (Phase 9). Until then it is `null`. */
  profileImage: null;
  availabilityStatement: string | null;
  professionalLinks: { label: string; address: string }[];
  publicContactDetails: { label: string; value: string }[];
  siteTitle: string | null;
  siteDescription: string | null;
  /** The default sharing image arrives with the image endpoints (Phase 9). Until then it is `null`. */
  defaultShareImage: null;
}

/**
 * ADM-SET-01 and ADM-SET-02 (`API_DESIGN.md` Sections 7 and 7.9): the public fields, plus `id`,
 * `createdAt`, and `updatedAt`. The private change list is not in it: the Dashboard presents that
 * (ADM-DSH-01).
 */
export interface AdminSettingView extends PublicSettingView {
  id: string;
  createdAt: string;
  updatedAt: string;
}

const toLink = (link: LinkSource) => ({ label: link.label, address: link.address });
const toContactDetail = (detail: ContactDetailSource) => ({
  label: detail.label,
  value: detail.value,
});

/**
 * The only shape of the Setting that a visitor receives. It names every field it returns (the
 * allow-list of ADR-18), so a private field, a system field, or a field added to the Setting later
 * cannot appear in the public response until someone writes it here on purpose. There is no `id`
 * and there are no times: the contract does not show them to visitors.
 *
 * The images are written as `null` for now. The image mappers arrive with the image endpoints in
 * Phase 9, and until then no image can be stored through the API, so nothing is hidden by this.
 */
export const toPublicSetting: Mapper<PublicSettingSource, PublicSettingView> = (setting) => ({
  ownerName: setting.ownerName,
  headline: setting.headline,
  homeIntroduction: setting.homeIntroduction ?? null,
  aboutNarrative: setting.aboutNarrative ?? null,
  professionalBackground: setting.professionalBackground ?? null,
  profileImage: null,
  availabilityStatement: setting.availabilityStatement ?? null,
  professionalLinks: mapItems(toLink)(setting.professionalLinks),
  publicContactDetails: mapItems(toContactDetail)(setting.publicContactDetails),
  siteTitle: setting.siteTitle ?? null,
  siteDescription: setting.siteDescription ?? null,
  defaultShareImage: null,
});

/**
 * The Admin's view of the Setting. It is a separate mapper from the public one, never the public
 * mapper with a flag (ADR-18), and it names every field too: nothing the database holds reaches the
 * response unless it is written here. The private change list stays out, and so does the internal
 * version marker.
 */
export const toAdminSetting: Mapper<AdminSettingSource, AdminSettingView> = (setting) => ({
  id: setting._id.toString(),
  ownerName: setting.ownerName,
  headline: setting.headline,
  homeIntroduction: setting.homeIntroduction ?? null,
  aboutNarrative: setting.aboutNarrative ?? null,
  professionalBackground: setting.professionalBackground ?? null,
  profileImage: null,
  availabilityStatement: setting.availabilityStatement ?? null,
  professionalLinks: mapItems(toLink)(setting.professionalLinks),
  publicContactDetails: mapItems(toContactDetail)(setting.publicContactDetails),
  siteTitle: setting.siteTitle ?? null,
  siteDescription: setting.siteDescription ?? null,
  defaultShareImage: null,
  createdAt: setting.createdAt.toISOString(),
  updatedAt: setting.updatedAt.toISOString(),
});
