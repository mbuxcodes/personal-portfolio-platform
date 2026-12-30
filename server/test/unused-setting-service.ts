import type { SettingsControllerDependencies } from '../src/modules/settings/settings.controller.js';

/**
 * A Settings service for tests that build the whole application but are not about Settings: the
 * session, the cross-site check, the headers, the registry of admin routes. It stands where the
 * real service stands, so those tests compile and their routes exist, and any request that does
 * reach a Settings operation fails loudly instead of reading a database the test never started.
 *
 * A test about Settings builds the real service (`createSettingService`).
 */
export const unusedSettingService: SettingsControllerDependencies['settingService'] = {
  readPublic: () => Promise.reject(new Error('The Setting service is not used in this test')),
  readForAdmin: () => Promise.reject(new Error('The Setting service is not used in this test')),
  update: () => Promise.reject(new Error('The Setting service is not used in this test')),
};
