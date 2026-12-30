import { describe, expect, it } from 'vitest';
import { CONTENT_AREAS } from '#modules/settings/settings.model';
import { createSettingRepository } from '#modules/settings/settings.repository';
import {
  createContentChangeTracker,
  type ContentChangeStore,
} from '#modules/settings/settings.change-tracking.service';
import { useTestDatabase } from '../../../test/database-harness.js';
import { createMemoryLogger } from '../../../test/memory-logger.js';

/**
 * The content change tracking service (ADR-24, A-11, FR-DASH-003), against a real database engine
 * for the success path and with a store that fails for the failure path.
 */
useTestDatabase();

const repository = createSettingRepository();
const FIRST = new Date('2026-12-10T10:00:00.000Z');
const SECOND = new Date('2026-12-11T11:30:00.000Z');

const seedSetting = () => repository.create({ ownerName: 'Alex Morgan', headline: 'Engineer' });
const storedChanges = async () => (await repository.read())?.contentAreaChanges ?? [];

function trackerAt(moment: Date, store: ContentChangeStore = repository) {
  const memory = createMemoryLogger();
  const tracker = createContentChangeTracker({ store, logger: memory.logger, now: () => moment });
  return { tracker, ...memory };
}

describe('content change tracker: success', () => {
  it('records the time of the change for the area', async () => {
    await seedSetting();
    const { tracker, entries } = trackerAt(FIRST);

    await expect(tracker.recordChange('settings')).resolves.toBe(true);

    expect(await storedChanges()).toEqual([{ area: 'settings', lastChangedAt: FIRST }]);
    expect(entries).toEqual([]);
  });

  it.each(CONTENT_AREAS)('records the %s area', async (area) => {
    await seedSetting();
    const { tracker } = trackerAt(FIRST);

    await expect(tracker.recordChange(area)).resolves.toBe(true);

    expect(await storedChanges()).toEqual([{ area, lastChangedAt: FIRST }]);
  });

  it('keeps one entry for each area and moves its time forward on a later change', async () => {
    await seedSetting();

    await trackerAt(FIRST).tracker.recordChange('skills');
    await trackerAt(FIRST).tracker.recordChange('blog');
    await trackerAt(SECOND).tracker.recordChange('skills');

    const changes = await storedChanges();
    expect(changes).toHaveLength(2);
    expect(changes).toEqual(
      expect.arrayContaining([
        { area: 'skills', lastChangedAt: SECOND },
        { area: 'blog', lastChangedAt: FIRST },
      ]),
    );
  });

  it('records all seven areas, one entry each', async () => {
    await seedSetting();
    const { tracker } = trackerAt(FIRST);

    await Promise.all(CONTENT_AREAS.map((area) => tracker.recordChange(area)));

    const areas = (await storedChanges()).map((entry) => entry.area).sort();
    expect(areas).toEqual([...CONTENT_AREAS].sort());
  });

  it('does not touch the public fields of the Setting', async () => {
    await seedSetting();

    await trackerAt(FIRST).tracker.recordChange('projects');

    const stored = await repository.read();
    expect(stored).toMatchObject({ ownerName: 'Alex Morgan', headline: 'Engineer' });
  });
});

describe('content change tracker: failure is logged and never thrown (ADR-24)', () => {
  const failingStore = (error: unknown) => ({
    recordAreaChange: () => Promise.reject(error),
  });

  it('logs an error that names the area and the failure, and returns false', async () => {
    const { tracker, entries } = trackerAt(FIRST, failingStore(new Error('database went away')));

    await expect(tracker.recordChange('settings')).resolves.toBe(false);

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      level: 'error',
      event: 'content_change_tracking_failed',
      area: 'settings',
      error: { name: 'Error', message: 'database went away' },
    });
  });

  it('does not throw, even when what was thrown is not an Error', async () => {
    const { tracker, entries } = trackerAt(FIRST, failingStore('a plain text'));

    await expect(tracker.recordChange('blog')).resolves.toBe(false);

    expect(entries[0]).toMatchObject({
      event: 'content_change_tracking_failed',
      area: 'blog',
      error: { name: 'NonError', message: 'a plain text' },
    });
  });

  it('logs and returns false when there is no Setting to hold the record', async () => {
    const { tracker, entries } = trackerAt(FIRST);

    await expect(tracker.recordChange('settings')).resolves.toBe(false);

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      level: 'error',
      event: 'content_change_tracking_failed',
      area: 'settings',
      reason: 'setting_missing',
    });
  });

  it('records the next change normally after a failure: the stale date is corrected', async () => {
    await seedSetting();
    await trackerAt(FIRST, failingStore(new Error('down'))).tracker.recordChange('skills');
    expect(await storedChanges()).toEqual([]);

    await expect(trackerAt(SECOND).tracker.recordChange('skills')).resolves.toBe(true);

    expect(await storedChanges()).toEqual([{ area: 'skills', lastChangedAt: SECOND }]);
  });
});
