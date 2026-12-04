import { describe, expect, it } from 'vitest';
import { AUDIT_EVENT_TYPES, createAuditLog } from '#utils/audit-log';
import { createMemoryLogger } from '../../test/memory-logger.js';

function setup() {
  const memory = createMemoryLogger();
  const requestLogger = memory.logger.child({ requestId: 'req_audit' });
  return { ...memory, audit: createAuditLog(requestLogger) };
}

describe('audit log', () => {
  it('uses the event types of the security and audit events', () => {
    expect(AUDIT_EVENT_TYPES).toEqual({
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
    });
  });

  it('logs a successful sign-in at info level', () => {
    const { audit, entries } = setup();

    audit.signInSucceeded();

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      level: 'info',
      event: 'sign_in_succeeded',
      category: 'security',
      requestId: 'req_audit',
    });
  });

  it('logs a failed sign-in at warning level, with no credential field', () => {
    const { audit, entries } = setup();

    audit.signInFailed();

    expect(entries[0]).toMatchObject({
      level: 'warn',
      event: 'sign_in_failed',
      category: 'security',
    });
    // The entry has the fields of every other security entry and nothing more.
    audit.passwordChanged();
    expect(Object.keys(entries[0] ?? {}).sort()).toEqual(Object.keys(entries[1] ?? {}).sort());
  });

  it('logs a block at warning level, with how long it lasts when known', () => {
    const { audit, entries } = setup();

    audit.signInBlocked({ retryAfterSeconds: 900 });
    audit.signInBlocked();

    expect(entries[0]).toMatchObject({
      level: 'warn',
      event: 'sign_in_blocked',
      retryAfterSeconds: 900,
    });
    expect(entries[1]).not.toHaveProperty('retryAfterSeconds');
  });

  it('logs the end of a session with its reason', () => {
    const { audit, entries } = setup();

    audit.sessionEnded({ reason: 'expired' });

    expect(entries[0]).toMatchObject({
      level: 'info',
      event: 'session_ended',
      category: 'security',
      reason: 'expired',
    });
  });

  it('logs a password change at info level', () => {
    const { audit, entries } = setup();

    audit.passwordChanged();

    expect(entries[0]).toMatchObject({
      level: 'info',
      event: 'password_changed',
      category: 'security',
    });
  });

  it('logs a refused password change at warn level, with nothing about the request', () => {
    const { audit, entries } = setup();

    audit.passwordChangeRefused();

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      level: 'warn',
      event: 'password_change_refused',
      category: 'security',
    });
    // It has the fields of every other security entry and nothing more.
    audit.passwordChanged();
    expect(Object.keys(entries[0] ?? {}).sort()).toEqual(Object.keys(entries[1] ?? {}).sort());
  });

  it('logs an admin change with the action, the resource type, and the identifier', () => {
    const { audit, entries } = setup();

    audit.adminChange({
      action: 'publish',
      resourceType: 'article',
      resourceId: '65a1b2c3d4e5f60718293a4b',
    });

    expect(entries[0]).toEqual({
      level: 'info',
      time: expect.any(String),
      event: 'admin_change',
      category: 'audit',
      requestId: 'req_audit',
      action: 'publish',
      resourceType: 'article',
      resourceId: '65a1b2c3d4e5f60718293a4b',
    });
  });

  it('writes only the fields it is designed to write, even when more are passed in', () => {
    const { audit, output } = setup();

    audit.adminChange({
      action: 'update',
      resourceType: 'project',
      resourceId: 'abc123',
      // Not part of the contract: a caller that bypasses the types still cannot log these.
      ...({ body: 'BODY_CANARY', password: 'PASSWORD_CANARY', title: 'TITLE_CANARY' } as object),
    });
    audit.signInFailed(...([{ password: 'PASSWORD_CANARY' }] as unknown as []));
    audit.sessionEnded({ reason: 'sign_out', ...({ token: 'TOKEN_CANARY' } as object) });

    expect(output()).not.toMatch(/CANARY/);
  });

  it('never writes credentials when a caller tries to log them through a security event', () => {
    const { audit, output } = setup();

    audit.signInBlocked({ retryAfterSeconds: 60, ...({ password: 'PASSWORD_CANARY' } as object) });

    expect(output()).not.toContain('PASSWORD_CANARY');
  });
  it('logs the owner setup and the password reset of the operations tool, with their source', () => {
    const { audit, entries } = setup();

    audit.ownerCreated();
    audit.passwordReset();

    expect(
      entries.map(({ level, event, category, source }) => ({ level, event, category, source })),
    ).toEqual([
      { level: 'info', event: 'owner_created', category: 'security', source: 'operations_tool' },
      { level: 'info', event: 'password_reset', category: 'security', source: 'operations_tool' },
    ]);
    // Only the fields of the event: nothing that could carry a credential.
    expect(Object.keys(entries[0] ?? {}).sort()).toEqual([
      'category',
      'event',
      'level',
      'requestId',
      'source',
      'time',
    ]);
  });
});

describe('audit log: session renewal and refusals (M5.3)', () => {
  it('logs a renewal at info level with the security category and nothing else', () => {
    const { audit, entries } = setup();

    audit.sessionRenewed();

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      level: 'info',
      event: 'session_renewed',
      category: 'security',
      requestId: 'req_audit',
    });
    expect(Object.keys(entries[0] ?? {}).sort()).toEqual([
      'category',
      'event',
      'level',
      'requestId',
      'time',
    ]);
  });

  it.each([
    ['access', 'invalid', 'warn'],
    ['renewal', 'invalid', 'warn'],
    ['access', 'unknown_admin', 'warn'],
    ['access', 'expired', 'info'],
    ['renewal', 'past_maximum_lifetime', 'info'],
    ['renewal', 'revoked', 'info'],
  ] as const)('logs a refused %s credential (%s) at %s level', (credential, reason, level) => {
    const { audit, entries } = setup();

    audit.sessionRefused({ credential, reason });

    expect(entries[0]).toMatchObject({
      level,
      event: 'session_refused',
      category: 'security',
      kind: credential,
      reason,
    });
  });

  it('keeps the credential kind readable: the field name is not one the logger redacts', () => {
    const { audit, output } = setup();

    audit.sessionRefused({ credential: 'renewal', reason: 'expired' });

    expect(output()).toContain('"kind":"renewal"');
    expect(output()).not.toContain('REDACTED');
  });
});
