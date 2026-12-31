import { afterEach, describe, expect, it, vi } from 'vitest';
import { SkillModel } from '#modules/skills/skills.model';
import { skillRepository, type NewSkill } from '#modules/skills/skills.repository';
import { DuplicateSkillError, ValidationFailedError } from '#utils/application-error';
import { useTestDatabase } from '../../../test/database-harness.js';

useTestDatabase();
afterEach(() => void vi.restoreAllMocks());

const add = (name: string, category = 'Frontend', extra: Partial<NewSkill> = {}) =>
  skillRepository.create({ name, category, ...extra });
const listed = async () =>
  (await skillRepository.findAll()).map(({ category, name }) => `${category}/${name}`);

describe('the unique name-within-category index (DV-008, TD-033)', () => {
  it('is unique and ignores letter case', async () => {
    const indexes = await SkillModel.collection.indexes();

    expect(indexes).toContainEqual(
      expect.objectContaining({
        key: { category: 1, name: 1 },
        unique: true,
        collation: expect.objectContaining({ locale: 'en', strength: 2 }),
      }),
    );
  });

  it.each([
    ['react', 'Frontend'],
    ['REACT', 'Frontend'],
    ['React', 'frontend'],
    ['  React  ', ' Frontend '],
  ])('refuses %j in %j beside React in Frontend', async (name, category) => {
    await add('React');

    await expect(add(name, category)).rejects.toBeInstanceOf(DuplicateSkillError);
    expect(await SkillModel.countDocuments()).toBe(1);
  });

  it('allows the same name in another category', async () => {
    await add('React');
    await add('React', 'Backend');

    expect(await listed()).toEqual(['Backend/React', 'Frontend/React']);
  });

  it('stores only one of many simultaneous creations', async () => {
    const spellings = ['React', 'react', 'REACT', 'ReAct', 'rEACT', 'React'];

    const results = await Promise.allSettled(spellings.map((name) => add(name)));

    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    for (const result of results) {
      if (result.status === 'rejected') expect(result.reason).toBeInstanceOf(DuplicateSkillError);
    }
    expect(await SkillModel.countDocuments()).toBe(1);
  });

  it('refuses a change that would make a duplicate, and changes nothing', async () => {
    await add('React');
    const vue = await add('Vue');

    await expect(
      skillRepository.update(vue._id.toString(), { name: 'REACT' }),
    ).rejects.toBeInstanceOf(DuplicateSkillError);
    expect(await listed()).toEqual(['Frontend/React', 'Frontend/Vue']);
  });
});

describe('ordering', () => {
  it('is by category, then name, without regard to letter case', async () => {
    await add('zsh', 'tools');
    await add('TypeScript', 'Languages');
    await add('Git', 'tools');
    await add('css', 'Languages');
    await add('Docker', 'DevOps');

    expect(await listed()).toEqual([
      'DevOps/Docker',
      'Languages/css',
      'Languages/TypeScript',
      'tools/Git',
      'tools/zsh',
    ]);
  });
});

describe('queries and writes', () => {
  it('returns plain records', async () => {
    const created = await add('React');

    expect(await skillRepository.findById(created._id.toString())).toEqual(created);
    expect(created).not.toHaveProperty('__v');
  });

  it('finds a name ignoring letter case, and can leave one record out', async () => {
    const react = await add('React');

    expect(await skillRepository.findByNameAndCategory('REACT', 'FRONTEND')).toEqual(react);
    expect(
      await skillRepository.findByNameAndCategory('React', 'Frontend', react._id.toString()),
    ).toBeNull();
  });

  it('finds the oldest skill of a category', async () => {
    await add('Vue', 'Frontend');
    await add('Angular', 'Frontend');

    expect((await skillRepository.findOldestInCategory('frontend'))?.name).toBe('Vue');
  });

  it('removes the level with null', async () => {
    const react = await add('React', 'Frontend', { level: 'expert' });

    const updated = await skillRepository.update(react._id.toString(), { level: null });

    expect(updated).not.toHaveProperty('level');
    expect(await SkillModel.collection.findOne()).not.toHaveProperty('level');
  });

  it('refuses a level outside the fixed set in the data layer', async () => {
    await expect(add('React', 'Frontend', { level: 'guru' as never })).rejects.toBeInstanceOf(
      ValidationFailedError,
    );
  });

  it('answers null when the skill is removed while it is being changed', async () => {
    const react = await add('React');
    const save = SkillModel.prototype.save;
    vi.spyOn(SkillModel.prototype, 'save').mockImplementationOnce(async function (
      this: InstanceType<typeof SkillModel>,
    ) {
      await SkillModel.deleteMany({});
      return save.call(this);
    });

    expect(await skillRepository.update(react._id.toString(), { name: 'Preact' })).toBeNull();
  });

  it('reports whether there was a skill to delete', async () => {
    const react = await add('React');

    expect(await skillRepository.delete(react._id.toString())).toBe(true);
    expect(await skillRepository.delete(react._id.toString())).toBe(false);
  });
});
