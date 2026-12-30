import type { ContentChangeTracker } from '#modules/settings/settings.change-tracking.service';
import {
  settingRepository,
  type NewSetting,
  type SettingChanges,
  type SettingRecord,
  type SettingRepository,
} from '#modules/settings/settings.repository';
import { InternalError } from '#utils/application-error';
import type { AuditLog } from '#utils/audit-log';

/** What the owner gives at setup. Every other public field starts empty and is edited later. */
export interface InitialSetting {
  ownerName: string;
  headline: string;
}

/** The part of the Setting repository that this service uses. */
export type SettingStore = Pick<SettingRepository, 'read' | 'create' | 'validateNew' | 'update'>;

type LinkList = NonNullable<SettingChanges['professionalLinks']>;
type ContactDetailList = NonNullable<SettingChanges['publicContactDetails']>;

/**
 * The text and list fields that ADM-SET-02 changes (`API_DESIGN.md` Section 7.9), as the request
 * schema parsed them. A field that is left out is not changed. `null` removes the value of an
 * optional text field and clears a list. The images are not here: they change through their own
 * endpoints (Phase 9).
 */
export interface SettingUpdate {
  ownerName?: string;
  headline?: string;
  homeIntroduction?: string | null;
  aboutNarrative?: string | null;
  professionalBackground?: string | null;
  availabilityStatement?: string | null;
  professionalLinks?: LinkList | null;
  publicContactDetails?: ContactDetailList | null;
  siteTitle?: string | null;
  siteDescription?: string | null;
}

const newSettingOf = ({ ownerName, headline }: InitialSetting): NewSetting => ({
  ownerName,
  headline,
});

/**
 * What the repository is asked to store. `undefined` stays out, so an omitted field is not
 * changed. A list that is `null` becomes the empty list: a list always exists and is replaced as a
 * whole (`DATABASE_DESIGN.md` Section 6.9), so "clear" and "replace with nothing" are one thing.
 */
function toStoredChanges(update: SettingUpdate): SettingChanges {
  const { professionalLinks, publicContactDetails, ...texts } = update;
  return {
    ...texts,
    ...(professionalLinks === undefined ? {} : { professionalLinks: professionalLinks ?? [] }),
    ...(publicContactDetails === undefined
      ? {}
      : { publicContactDetails: publicContactDetails ?? [] }),
  };
}

/**
 * The service of the single Setting. It holds the rules of the Setting: that it must exist before
 * anyone reads it, that `null` clears a list, and that a successful change is recorded in the
 * `settings` area (ADR-24). A controller only reads the request, calls one of these, and chooses
 * a mapper. These return stored records and never a view: what a caller may see is decided by the
 * mappers.
 *
 * The change tracker is passed in because it needs a logger and a clock, which the process owns.
 * Setup does not need it, so it is optional, and changing the Setting without one is refused
 * loudly instead of silently leaving the change unrecorded.
 */
export function createSettingService(
  store: SettingStore = settingRepository,
  changeTracker?: ContentChangeTracker,
) {
  /**
   * The Setting always exists once setup has run (`API_DESIGN.md` Section 7.9). When it does not,
   * the service cannot do its job and nobody sent anything wrong: it is a failure of the
   * installation, so it is an internal error with the reason in the log, never a "not found".
   * For the public read it also makes the availability check fail, which is what it should do
   * (TD-042).
   */
  const requireSetting = (setting: SettingRecord | null): SettingRecord => {
    if (setting === null) {
      throw new InternalError({ cause: new Error('The Setting record does not exist') });
    }
    return setting;
  };

  return {
    /** Whether the one Setting record exists. */
    async exists(): Promise<boolean> {
      return (await store.read()) !== null;
    },

    /**
     * Applies every data rule to the first Setting and stores nothing.
     * @throws ValidationFailedError naming each field that breaks a rule.
     */
    async validateInitial(initial: InitialSetting): Promise<void> {
      await store.validateNew(newSettingOf(initial));
    },

    /** Stores the first Setting. A second one is stopped by the data layer (TD-034). */
    async createInitial(initial: InitialSetting): Promise<void> {
      await store.create(newSettingOf(initial));
    },

    /**
     * The Setting for PUB-SET-01. It reads the database on every call: there is no cache here
     * (ADR-15), and the availability check relies on it (TD-042). The public mapper decides which
     * fields a visitor sees.
     * @throws InternalError when the Setting does not exist.
     */
    async readPublic(): Promise<SettingRecord> {
      return requireSetting(await store.read());
    },

    /**
     * The Setting for ADM-SET-01. The admin mapper decides what the Admin sees.
     * @throws InternalError when the Setting does not exist.
     */
    async readForAdmin(): Promise<SettingRecord> {
      return requireSetting(await store.read());
    },

    /**
     * ADM-SET-02. Changes the given text and list fields and returns the Setting after the change.
     * Every data rule runs in the data layer, so a value the request schema let through but the
     * data rules refuse is a `ValidationFailedError`, and nothing is stored or recorded.
     *
     * After the write has succeeded, the `settings` area is recorded as changed and the change is
     * written to the admin log. Recording is best effort (ADR-24): `recordChange` never throws, so
     * a failure to record is logged by the tracker and the change still succeeds. A request that
     * gives no field changes nothing, so nothing is recorded.
     *
     * A field that is given with the value it already has counts as a change. The service cannot
     * tell the two apart without an extra read, and the Dashboard date moving on a save that
     * changed nothing is harmless.
     *
     * @throws InternalError when the Setting does not exist.
     */
    async update(update: SettingUpdate, auditLog: AuditLog): Promise<SettingRecord> {
      if (changeTracker === undefined) {
        throw new Error('The Setting service was created without a change tracker');
      }

      const changes = toStoredChanges(update);
      if (Object.keys(changes).length === 0) return requireSetting(await store.read());

      const updated = requireSetting(await store.update(changes));
      await changeTracker.recordChange('settings');
      auditLog.adminChange({
        action: 'update',
        resourceType: 'setting',
        resourceId: updated._id.toString(),
      });
      return updated;
    },
  };
}

export type SettingService = ReturnType<typeof createSettingService>;
