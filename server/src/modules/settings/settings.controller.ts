import type { Response } from 'express';
import { createAuditLog } from '#utils/audit-log';
import type { Logger } from '#utils/logger';
import { sendRevalidatedItem } from '#utils/public-caching';
import { getRequestContext } from '#utils/request-context';
import { sendItem } from '#utils/response';
import { toAdminSetting, toPublicSetting } from './settings.mappers.js';
import type { UpdateSettingsBody } from './settings.schema.js';
import type { SettingService } from './settings.service.js';

export interface SettingsControllerDependencies {
  settingService: Pick<SettingService, 'readPublic' | 'readForAdmin' | 'update'>;
  /** Used for admin log entries when a request has no logger of its own. */
  logger: Logger;
}

/**
 * The controller of the Settings module. It reads the validated input, calls one service
 * operation, chooses the response mapper, and sets the status and the headers. It holds no rule,
 * and it never touches the change tracker: the service records a change after its own write has
 * succeeded (ADR-24), so a controller cannot forget it or record a change that did not happen.
 * A failure is thrown by the service and leaves through the central error handler.
 */
export function createSettingsController({
  settingService,
  logger,
}: SettingsControllerDependencies) {
  return {
    /**
     * PUB-SET-01. The public mapper names the only fields a visitor may receive. The answer is
     * revalidated before every reuse and carries a validator (TD-037).
     */
    async readPublic(response: Response): Promise<void> {
      sendRevalidatedItem(response, toPublicSetting(await settingService.readPublic()));
    },

    /**
     * ADM-SET-01. The admin group has already accepted the session, and its responses are never
     * stored. The admin mapper names what the Admin sees.
     */
    async readForAdmin(response: Response): Promise<void> {
      sendItem(response, toAdminSetting(await settingService.readForAdmin()));
    },

    /** ADM-SET-02. Answers `200` with the Setting after the change, in the admin view. */
    async update(response: Response, body: UpdateSettingsBody): Promise<void> {
      const auditLog = createAuditLog(getRequestContext(response)?.logger ?? logger);
      sendItem(response, toAdminSetting(await settingService.update(body, auditLog)));
    },
  };
}

export type SettingsController = ReturnType<typeof createSettingsController>;
