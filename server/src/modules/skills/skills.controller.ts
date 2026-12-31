import type { Response } from 'express';
import { createAuditLog } from '#utils/audit-log';
import type { Logger } from '#utils/logger';
import { mapItems } from '#utils/mapper';
import { sendRevalidatedList } from '#utils/public-caching';
import { getRequestContext } from '#utils/request-context';
import { sendCreated, sendItem, sendList, sendNoContent } from '#utils/response';
import { toAdminSkill, toPublicSkillGroup } from './skills.mappers.js';
import type { CreateSkillBody, UpdateSkillBody } from './skills.schema.js';
import type { SkillService } from './skills.service.js';

export interface SkillsControllerDependencies {
  skillService: Pick<
    SkillService,
    'listGrouped' | 'list' | 'read' | 'create' | 'update' | 'remove'
  >;
  /** Used for admin log entries when a request has no logger of its own. */
  logger: Logger;
}

/**
 * The controller of the Skills module: read the validated input, call one service operation,
 * choose the mapper, set the status and headers. It holds no rule and never touches the change
 * tracker.
 */
export function createSkillsController({ skillService, logger }: SkillsControllerDependencies) {
  const auditLogOf = (response: Response) =>
    createAuditLog(getRequestContext(response)?.logger ?? logger);

  return {
    /** PUB-SKL-01. Revalidated before every reuse (TD-037). */
    async listPublic(response: Response): Promise<void> {
      const { groups, totalItems } = await skillService.listGrouped();
      sendRevalidatedList(response, mapItems(toPublicSkillGroup)(groups), totalItems);
    },

    /** ADM-SKL-01. */
    async list(response: Response): Promise<void> {
      const skills = await skillService.list();
      sendList(response, mapItems(toAdminSkill)(skills), skills.length);
    },

    /** ADM-SKL-02. */
    async create(response: Response, body: CreateSkillBody): Promise<void> {
      const created = await skillService.create(body, auditLogOf(response));
      sendCreated(response, toAdminSkill(created));
    },

    /** ADM-SKL-03. */
    async read(response: Response, id: string): Promise<void> {
      sendItem(response, toAdminSkill(await skillService.read(id)));
    },

    /** ADM-SKL-04. */
    async update(response: Response, id: string, body: UpdateSkillBody): Promise<void> {
      const updated = await skillService.update(id, body, auditLogOf(response));
      sendItem(response, toAdminSkill(updated));
    },

    /** ADM-SKL-05. */
    async remove(response: Response, id: string): Promise<void> {
      await skillService.remove(id, auditLogOf(response));
      sendNoContent(response);
    },
  };
}
