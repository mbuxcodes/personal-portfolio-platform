import type { Logger } from '#utils/logger';

/**
 * The event types for security and audit entries (ARCHITECTURE_DESIGN.md Sections 12.4 and 15.4).
 * They are the `event` of the entry, so entries can be found by type.
 */
export const AUDIT_EVENT_TYPES = {
  signInSucceeded: 'sign_in_succeeded',
  signInFailed: 'sign_in_failed',
  signInBlocked: 'sign_in_blocked',
  sessionRenewed: 'session_renewed',
  sessionRefused: 'session_refused',
  sessionEnded: 'session_ended',
  passwordChanged: 'password_changed',
  passwordChangeRefused: 'password_change_refused',
  adminChange: 'admin_change',
  ownerCreated: 'owner_created',
  passwordReset: 'password_reset',
} as const;

/** Where an event of the operations tool comes from: not a request, but the owner's own command. */
export const OPERATIONS_TOOL_SOURCE = 'operations_tool';

export type AdminAction = 'create' | 'update' | 'delete' | 'publish' | 'unpublish';

export type SessionEndReason = 'sign_out' | 'expired' | 'password_changed' | 'revoked';

/** Which credential was refused. */
export type SessionCredentialKind = 'access' | 'renewal';

/**
 * Why a credential that was presented was refused (M5.3). These are the reasons of the session
 * modules and never the client's own words. A request with no credential at all is not logged here:
 * it is the ordinary case of a visitor who is not signed in.
 *
 * - `invalid`: not authentic (malformed, tampered, wrong secret, wrong algorithm, wrong claims).
 * - `expired`: authentic, but past its expiry (the access lifetime or the inactivity limit).
 * - `past_maximum_lifetime`: authentic, but the session is older than the maximum session length.
 * - `revoked`: authentic, but issued before the validity moment (sign-out, password change or reset).
 * - `unknown_admin`: authentic, but the Admin it names does not exist.
 */
export type SessionRefusalReason =
  'invalid' | 'expired' | 'past_maximum_lifetime' | 'revoked' | 'unknown_admin';

export interface AdminChange {
  action: AdminAction;
  /** A stable lower-case noun, such as `project` or `article`. */
  resourceType: string;
  /** The identifier of the record. Never its content. */
  resourceId: string;
}

/**
 * Logging helpers for security events and admin changes. They are the only place these entries are
 * written, and they accept only the fields below: no credentials, no submitted values, and no
 * record content can be passed in. The request identifier comes from the logger they are given,
 * which should be the request's own logger (`getRequestContext(response).logger`).
 */
export interface AuditLog {
  signInSucceeded(): void;
  signInFailed(): void;
  signInBlocked(details?: { retryAfterSeconds?: number }): void;
  /** A session was renewed (AUTH-02). */
  sessionRenewed(): void;
  /** A credential that was presented was refused, by the session guard or by renewal. */
  sessionRefused(details: {
    credential: SessionCredentialKind;
    reason: SessionRefusalReason;
  }): void;
  sessionEnded(details: { reason: SessionEndReason }): void;
  passwordChanged(): void;
  /** A password change was refused because the current password was wrong (AUTH-05). */
  passwordChangeRefused(): void;
  adminChange(change: AdminChange): void;
  /** The operations tool created the owner account and the settings (M4.4). */
  ownerCreated(): void;
  /** The operations tool replaced the owner's password and ended every session (M4.4). */
  passwordReset(): void;
}

export function createAuditLog(logger: Logger): AuditLog {
  return {
    signInSucceeded: () => logger.info(AUDIT_EVENT_TYPES.signInSucceeded, { category: 'security' }),

    signInFailed: () => logger.warn(AUDIT_EVENT_TYPES.signInFailed, { category: 'security' }),

    signInBlocked: (details) =>
      logger.warn(AUDIT_EVENT_TYPES.signInBlocked, {
        category: 'security',
        retryAfterSeconds: details?.retryAfterSeconds,
      }),

    sessionRenewed: () => logger.info(AUDIT_EVENT_TYPES.sessionRenewed, { category: 'security' }),

    // A credential that is not authentic, or names no Admin, is a warning: nothing honest produces
    // it. One that was authentic and has ended is routine (every access credential does).
    sessionRefused: ({ credential, reason }) => {
      const level = reason === 'invalid' || reason === 'unknown_admin' ? 'warn' : 'info';
      // The field is `kind`: a name with `credential` in it is redacted by the logger (TD-028).
      logger[level](AUDIT_EVENT_TYPES.sessionRefused, {
        category: 'security',
        kind: credential,
        reason,
      });
    },

    sessionEnded: ({ reason }) =>
      logger.info(AUDIT_EVENT_TYPES.sessionEnded, { category: 'security', reason }),

    passwordChanged: () => logger.info(AUDIT_EVENT_TYPES.passwordChanged, { category: 'security' }),

    // A wrong current password from a signed-in session is worth a warning: it is how a stolen
    // session would try to learn the password. A weak or unchanged new password is not.
    passwordChangeRefused: () =>
      logger.warn(AUDIT_EVENT_TYPES.passwordChangeRefused, { category: 'security' }),

    adminChange: ({ action, resourceType, resourceId }) =>
      logger.info(AUDIT_EVENT_TYPES.adminChange, {
        category: 'audit',
        action,
        resourceType,
        resourceId,
      }),

    ownerCreated: () =>
      logger.info(AUDIT_EVENT_TYPES.ownerCreated, {
        category: 'security',
        source: OPERATIONS_TOOL_SOURCE,
      }),

    passwordReset: () =>
      logger.info(AUDIT_EVENT_TYPES.passwordReset, {
        category: 'security',
        source: OPERATIONS_TOOL_SOURCE,
      }),
  };
}
