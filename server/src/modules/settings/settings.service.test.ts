import { describe, expect, it } from 'vitest';
import { createAuditLog } from '#utils/audit-log';
import { InternalError, ValidationFailedError } from '#utils/application-error';
import { SettingModel } from '#modules/settings/settings.model';
import { createSettingRepository, type NewSetting } from '#modules/settings/settings.repository';
import { createContentChangeTracker } from '#modules/settings/settings.change-tracking.service';
import { createSettingService, type SettingUpdate } from '#modules/settings/settings.service';
import { useTestDatabase } from '../../../test/database-harness.js';
import { createMemoryLogger } from '../../../test/memory-logger.js';

/** The Settings service (M7.1), against a real database engine. */
useTestDatabase();

const repository = createSettingRepository();
const NOW = new Date('2026-12-14T12:00:00.000Z');

const seedSetting = (extra: Partial<NewSetting> = {}) =>
  repository.create({ ownerName: 'Alex Morgan', headline: 'Engineer', ...extra });

function build(
  trackerStore: Parameters<typeof createContentChangeTracker>[0]['store'] = repository,
) {
  const memory = createMemoryLogger();
  const tracker = createContentChangeTracker({
    store: trackerStore,
    logger: memory.logger,
    now: () => NOW,
  });
  const service = createSettingService(repository, tracker);
  return { service, tracker, auditLog: createAuditLog(memory.logger), ...memory };
}

const storedAreas = async () => (await repository.read())?.contentAreaChanges ?? [];

describe('Setting service: reads', () => {
  it('readPublic and readForAdmin return the stored Setting', async () => {
    await seedSetting({ siteTitle: 'Alex Morgan' });
    const { service } = build();

    expect(await service.readPublic()).toMatchObject({
      ownerName: 'Alex Morgan',
      siteTitle: 'Alex Morgan',
    });
    expect(await service.readForAdmin()).toMatchObject({
      ownerName: 'Alex Morgan',
      siteTitle: 'Alex Morgan',
    });
  });

  it('answers with an internal error when the Setting does not exist, and not with "not found"', async () => {
    const { service } = build();

    for (const read of [service.readPublic, service.readForAdmin]) {
      const failure = await read().catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(InternalError);
      expect(failure).toMatchObject({ status: 500, code: 'INTERNAL_ERROR' });
      expect((failure as InternalError).cause).toEqual(
        new Error('The Setting record does not exist'),
      );
    }
  });

  it('reads the database on every call, so a change is visible at once (BR-006, TD-042)', async () => {
    await seedSetting();
    const { service } = build();
    expect((await service.readPublic()).headline).toBe('Engineer');

    await SettingModel.collection.updateOne(
      {},
      { $set: { headline: 'Changed behind the service' } },
    );

    expect((await service.readPublic()).headline).toBe('Changed behind the service');
  });
});

describe('Setting service: update', () => {
  it('changes the provided text fields, returns the Setting after the change, and leaves the rest', async () => {
    await seedSetting({ siteTitle: 'Keep me' });
    const { service, auditLog } = build();

    const updated = await service.update(
      { ownerName: 'Sam Rivera', headline: 'Designer' },
      auditLog,
    );

    expect(updated).toMatchObject({
      ownerName: 'Sam Rivera',
      headline: 'Designer',
      siteTitle: 'Keep me',
    });
    expect(await repository.read()).toMatchObject({
      ownerName: 'Sam Rivera',
      headline: 'Designer',
      siteTitle: 'Keep me',
    });
  });

  it('sets the optional text fields', async () => {
    await seedSetting();
    const { service, auditLog } = build();
    const update: SettingUpdate = {
      homeIntroduction: 'Home',
      aboutNarrative: 'About',
      professionalBackground: 'Background',
      availabilityStatement: 'Open to roles',
      siteTitle: 'Title',
      siteDescription: 'Description',
    };

    await service.update(update, auditLog);

    expect(await repository.read()).toMatchObject(update);
  });

  it('replaces a list as a whole: entries that are not sent are gone', async () => {
    await seedSetting({
      professionalLinks: [
        { label: 'GitHub', address: 'https://github.com/example' },
        { label: 'LinkedIn', address: 'https://www.linkedin.com/in/example' },
      ],
      publicContactDetails: [{ label: 'Email', value: 'alex@example.com' }],
    });
    const { service, auditLog } = build();

    await service.update(
      { professionalLinks: [{ label: 'Site', address: 'https://alex.example' }] },
      auditLog,
    );

    const stored = await repository.read();
    expect(stored?.professionalLinks).toEqual([{ label: 'Site', address: 'https://alex.example' }]);
    expect(stored?.publicContactDetails).toEqual([{ label: 'Email', value: 'alex@example.com' }]);
  });

  it('keeps the order of the list that was sent', async () => {
    await seedSetting();
    const { service, auditLog } = build();
    const links = ['b', 'a', 'c'].map((label) => ({ label, address: `https://${label}.example` }));

    await service.update({ professionalLinks: links }, auditLog);

    expect((await repository.read())?.professionalLinks.map((link) => link.label)).toEqual([
      'b',
      'a',
      'c',
    ]);
  });

  it('null removes the value of an optional text field, so the record holds nothing for it', async () => {
    await seedSetting({ homeIntroduction: 'Home', siteTitle: 'Title' });
    const { service, auditLog } = build();

    await service.update({ homeIntroduction: null }, auditLog);

    const raw = await SettingModel.collection.findOne({});
    expect(raw).not.toHaveProperty('homeIntroduction');
    expect(raw).toMatchObject({ siteTitle: 'Title' });
  });

  it('null clears a list to the empty list, and the list still exists', async () => {
    await seedSetting({
      professionalLinks: [{ label: 'GitHub', address: 'https://github.com/example' }],
      publicContactDetails: [{ label: 'Email', value: 'alex@example.com' }],
    });
    const { service, auditLog } = build();

    const updated = await service.update(
      { professionalLinks: null, publicContactDetails: null },
      auditLog,
    );

    expect(updated.professionalLinks).toEqual([]);
    expect(updated.publicContactDetails).toEqual([]);
    expect(await SettingModel.collection.findOne({})).toMatchObject({
      professionalLinks: [],
      publicContactDetails: [],
    });
  });

  it('an empty list replaces the list with nothing', async () => {
    await seedSetting({ publicContactDetails: [{ label: 'Email', value: 'alex@example.com' }] });
    const { service, auditLog } = build();

    await service.update({ publicContactDetails: [] }, auditLog);

    expect((await repository.read())?.publicContactDetails).toEqual([]);
  });

  it('refuses a value that the data rules refuse, stores nothing, and records nothing', async () => {
    await seedSetting();
    const { service, auditLog, entries } = build();

    const failure = await service
      .update(
        { ownerName: 'Changed', professionalLinks: [{ label: 'x', address: 'not-a-web-address' }] },
        auditLog,
      )
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ValidationFailedError);
    expect(await repository.read()).toMatchObject({
      ownerName: 'Alex Morgan',
      professionalLinks: [],
    });
    expect(await storedAreas()).toEqual([]);
    expect(entries.map((entry) => entry.event)).toEqual([]);
  });

  it('answers with an internal error when the Setting does not exist, and records nothing', async () => {
    const { service, auditLog, entries } = build();

    const failure = await service
      .update({ headline: 'Engineer' }, auditLog)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(InternalError);
    expect(entries).toEqual([]);
  });
});

describe('Setting service: change tracking (ADR-24)', () => {
  it('records the settings area, and only that area, with the time of the change', async () => {
    await seedSetting();
    const { service, auditLog } = build();

    await service.update({ headline: 'Designer' }, auditLog);

    expect(await storedAreas()).toEqual([{ area: 'settings', lastChangedAt: NOW }]);
  });

  it('records the change after the write has been stored, not before', async () => {
    await seedSetting();
    const memory = createMemoryLogger();
    let headlineWhenRecorded: string | undefined;
    const tracker = {
      recordChange: async () => {
        headlineWhenRecorded = (await repository.read())?.headline;
        return true;
      },
    };
    const service = createSettingService(repository, tracker);

    await service.update({ headline: 'Designer' }, createAuditLog(memory.logger));

    expect(headlineWhenRecorded).toBe('Designer');
  });

  it('records a change that only clears values', async () => {
    await seedSetting({ siteTitle: 'Title' });
    const { service, auditLog } = build();

    await service.update({ siteTitle: null, professionalLinks: null }, auditLog);

    expect(await storedAreas()).toEqual([{ area: 'settings', lastChangedAt: NOW }]);
  });

  it('records nothing for a request that gives no field, and writes no entry to the log', async () => {
    await seedSetting();
    const { service, auditLog, entries } = build();

    const result = await service.update({}, auditLog);

    expect(result).toMatchObject({ ownerName: 'Alex Morgan' });
    expect(await storedAreas()).toEqual([]);
    expect(entries).toEqual([]);
  });

  it('a tracker failure is logged and the write still succeeds', async () => {
    await seedSetting();
    const { service, auditLog, entries } = build({
      recordAreaChange: () => Promise.reject(new Error('tracking store is down')),
    });

    const updated = await service.update({ headline: 'Designer' }, auditLog);

    expect(updated.headline).toBe('Designer');
    expect((await repository.read())?.headline).toBe('Designer');
    expect(await storedAreas()).toEqual([]);
    expect(entries.find((entry) => entry.event === 'content_change_tracking_failed')).toMatchObject(
      {
        level: 'error',
        area: 'settings',
        error: { message: 'tracking store is down' },
      },
    );
  });

  it('a tracker failure does not stop the admin log entry of the change', async () => {
    await seedSetting();
    const { service, auditLog, events } = build({
      recordAreaChange: () => Promise.reject(new Error('tracking store is down')),
    });

    await service.update({ headline: 'Designer' }, auditLog);

    expect(events()).toEqual(['content_change_tracking_failed', 'admin_change']);
  });

  it('refuses to change the Setting without a tracker, instead of silently not recording', async () => {
    await seedSetting();
    const memory = createMemoryLogger();
    const service = createSettingService(repository);

    await expect(
      service.update({ headline: 'Designer' }, createAuditLog(memory.logger)),
    ).rejects.toThrow('without a change tracker');
    expect((await repository.read())?.headline).toBe('Engineer');
  });
});

describe('Setting service: admin log', () => {
  it('writes one admin_change entry with the action, the resource type, and the identifier only', async () => {
    await seedSetting();
    const { service, auditLog, entries, output } = build();

    await service.update(
      { ownerName: 'Distinctive Owner Name', headline: 'Distinctive Headline' },
      auditLog,
    );

    const entry = entries.find((candidate) => candidate.event === 'admin_change');
    expect(entry).toMatchObject({
      level: 'info',
      category: 'audit',
      action: 'update',
      resourceType: 'setting',
      resourceId: '000000000000000000000002',
    });
    expect(output()).not.toContain('Distinctive');
  });
});
