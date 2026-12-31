import { describe, expect, it, vi } from 'vitest';
import { skillRepository } from '#modules/skills/skills.repository';
import { createSkillService, type SkillStore } from '#modules/skills/skills.service';
import { DuplicateSkillError, NotFoundError } from '#utils/application-error';
import { createAuditLog } from '#utils/audit-log';
import { useTestDatabase } from '../../../test/database-harness.js';
import { createMemoryLogger } from '../../../test/memory-logger.js';

useTestDatabase();

const UNKNOWN_ID = '0123456789abcdef01234567';

function setup(store: SkillStore = skillRepository) {
  const memory = createMemoryLogger();
  const tracker = { recordChange: vi.fn(() => Promise.resolve(true)) };
  const service = createSkillService(store, tracker);
  return { service, tracker, auditLog: createAuditLog(memory.logger), ...memory };
}

describe('category spelling reuse', () => {
  it('stores an existing category under its existing spelling', async () => {
    const { service, auditLog } = setup();
    await service.create({ name: 'React', category: 'Frontend' }, auditLog);

    const created = await service.create({ name: 'Vue', category: '  FRONTEND ' }, auditLog);

    expect(created.category).toBe('Frontend');
  });

  it('applies on a move to another category', async () => {
    const { service, auditLog } = setup();
    await service.create({ name: 'Node.js', category: 'Backend' }, auditLog);
    const react = await service.create({ name: 'React', category: 'Frontend' }, auditLog);

    const moved = await service.update(react._id.toString(), { category: 'backend' }, auditLog);

    expect(moved.category).toBe('Backend');
  });

  it('lets the only skill of a category correct its letter case', async () => {
    const { service, auditLog } = setup();
    const react = await service.create({ name: 'React', category: 'frontend' }, auditLog);

    const updated = await service.update(react._id.toString(), { category: 'Frontend' }, auditLog);

    expect(updated.category).toBe('Frontend');
  });
});

describe('duplicates', () => {
  it('rejects a duplicate before writing', async () => {
    const { service, auditLog, tracker } = setup();
    await service.create({ name: 'React', category: 'Frontend' }, auditLog);
    tracker.recordChange.mockClear();

    await expect(
      service.create({ name: ' react ', category: 'frontend' }, auditLog),
    ).rejects.toBeInstanceOf(DuplicateSkillError);
    expect(tracker.recordChange).not.toHaveBeenCalled();
  });

  it('gets the same error from the index when the check is passed by both writers', async () => {
    // The check finds nothing for either request, as in a real race. Only the index is left.
    const { service, auditLog, tracker } = setup({
      ...skillRepository,
      findByNameAndCategory: () => Promise.resolve(null),
    });

    const results = await Promise.allSettled([
      service.create({ name: 'React', category: 'Frontend' }, auditLog),
      service.create({ name: 'react', category: 'Frontend' }, auditLog),
    ]);

    const failures = results.filter((result) => result.status === 'rejected');
    expect(failures).toHaveLength(1);
    expect(failures[0]?.reason).toBeInstanceOf(DuplicateSkillError);
    expect(failures[0]?.reason.details).toEqual([
      expect.objectContaining({ field: 'name', code: 'DUPLICATE' }),
    ]);
    expect(await service.list()).toHaveLength(1);
    expect(tracker.recordChange).toHaveBeenCalledTimes(1);
  });

  it('does not treat a skill as a duplicate of itself', async () => {
    const { service, auditLog } = setup();
    const react = await service.create({ name: 'react', category: 'Frontend' }, auditLog);

    const updated = await service.update(react._id.toString(), { name: 'React' }, auditLog);

    expect(updated.name).toBe('React');
  });
});

describe('change tracking (ADR-24)', () => {
  it('records the skills area and logs an admin change for every write', async () => {
    const { service, auditLog, tracker, entries } = setup();

    const react = await service.create({ name: 'React', category: 'Frontend' }, auditLog);
    const id = react._id.toString();
    await service.update(id, { level: 'advanced' }, auditLog);
    await service.remove(id, auditLog);

    expect(tracker.recordChange.mock.calls).toEqual([['skills'], ['skills'], ['skills']]);
    expect(entries.filter((entry) => entry.event === 'admin_change')).toEqual(
      ['create', 'update', 'delete'].map((action) =>
        expect.objectContaining({ action, resourceType: 'skill', resourceId: id }),
      ),
    );
  });

  it('records nothing for reads, an empty update, or a missing skill', async () => {
    const { service, auditLog, tracker } = setup();
    const react = await service.create({ name: 'React', category: 'Frontend' }, auditLog);
    tracker.recordChange.mockClear();

    await service.listGrouped();
    await service.read(react._id.toString());
    await service.update(react._id.toString(), {}, auditLog);
    await expect(service.update(UNKNOWN_ID, { name: 'X' }, auditLog)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(service.remove(UNKNOWN_ID, auditLog)).rejects.toBeInstanceOf(NotFoundError);

    expect(tracker.recordChange).not.toHaveBeenCalled();
  });
});

describe('grouping', () => {
  it('counts skills, and joins categories that differ only in letter case', async () => {
    const { service } = setup();
    // Written through the repository, as two simultaneous first uses of a category could leave it.
    await skillRepository.create({ name: 'React', category: 'Frontend' });
    await skillRepository.create({ name: 'Vue', category: 'frontend' });

    const { groups, totalItems } = await service.listGrouped();

    expect(totalItems).toBe(2);
    expect(groups.map((group) => [group.category, group.skills.length])).toEqual([['Frontend', 2]]);
  });
});
