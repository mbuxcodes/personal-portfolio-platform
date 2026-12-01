import {
  settingRepository,
  type NewSetting,
  type SettingRepository,
} from '#modules/settings/settings.repository';

/** What the owner gives at setup. Every other public field starts empty and is edited later. */
export interface InitialSetting {
  ownerName: string;
  headline: string;
}

/** The part of the Setting repository that this service uses. */
export type SettingStore = Pick<SettingRepository, 'read' | 'create' | 'validateNew'>;

const newSettingOf = ({ ownerName, headline }: InitialSetting): NewSetting => ({
  ownerName,
  headline,
});

/**
 * The service of the single Setting. Only the part that setup needs exists: the change tracking and
 * the editing operations arrive with their milestones (M7.1 and later).
 */
export function createSettingService(store: SettingStore = settingRepository) {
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
  };
}

export type SettingService = ReturnType<typeof createSettingService>;
