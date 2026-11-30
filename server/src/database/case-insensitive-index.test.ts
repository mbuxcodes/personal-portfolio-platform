import mongoose, { Schema } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { DuplicateSkillError } from '#utils/application-error';
import { translateDataErrors } from '#database/data-errors';
import { caseInsensitiveCollation, schemaOptions } from '#database/mongoose-conventions';
import { useTestDatabase } from '../../test/database-harness.js';

// The connection builds the indexes of every model defined above this line, before the first test.
useTestDatabase();

interface SkillFields {
  name: string;
  category: string;
}

/** The shape of the Skill rule (TD-033, DV-008), used here to prove the engine supports it. */
const skillSchema = new Schema<SkillFields>(
  {
    name: { type: String, required: true, trim: true },
    category: { type: String, required: true, trim: true },
  },
  schemaOptions(),
);
skillSchema.index(
  { name: 1, category: 1 },
  { unique: true, collation: caseInsensitiveCollation() },
);

const SkillModel = mongoose.model<SkillFields>('IndexProbeSkill', skillSchema);

const create = (name: string, category: string) =>
  translateDataErrors(() => SkillModel.create({ name, category }), {
    onDuplicate: ({ details, cause }) => new DuplicateSkillError(details, { cause }),
  });

describe('case-insensitive unique indexes', () => {
  it('are built with the case-insensitive rule before the server accepts requests', async () => {
    const indexes = await SkillModel.collection.indexes();

    const index = indexes.find((candidate) => candidate.name === 'name_1_category_1');

    expect(index).toMatchObject({ unique: true, collation: { locale: 'en', strength: 2 } });
  });

  it('reject the same name in another letter case, in the same category', async () => {
    await create('Node.js', 'Backend');

    await expect(create('NODE.JS', 'Backend')).rejects.toBeInstanceOf(DuplicateSkillError);
    await expect(create('node.js', 'Backend')).rejects.toBeInstanceOf(DuplicateSkillError);
    await expect(SkillModel.countDocuments()).resolves.toBe(1);
  });

  it('name the fields of the index in the typed error', async () => {
    await create('Node.js', 'Backend');

    const failure = await create('node.js', 'backend').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(DuplicateSkillError);
    expect((failure as DuplicateSkillError).status).toBe(409);
    expect((failure as DuplicateSkillError).details?.map(({ field }) => field).sort()).toEqual([
      'category',
      'name',
    ]);
  });

  it('reject the same name once surrounding spaces are removed', async () => {
    await create('Node.js', 'Backend');

    await expect(create('  node.js  ', 'Backend')).rejects.toBeInstanceOf(DuplicateSkillError);
  });

  it('allow the same name in another category', async () => {
    await create('Testing', 'Backend');

    await expect(create('testing', 'Frontend')).resolves.toMatchObject({ name: 'testing' });
    await expect(SkillModel.countDocuments()).resolves.toBe(2);
  });

  it('still tell apart names that differ by more than letter case', async () => {
    await create('Node', 'Backend');

    await expect(create('Nodes', 'Backend')).resolves.toMatchObject({ name: 'Nodes' });
    await expect(create('Nodé', 'Backend')).resolves.toMatchObject({ name: 'Nodé' });
  });

  it('hold under simultaneous requests: exactly one of them is stored', async () => {
    const names = ['React', 'REACT', 'react', 'rEACT', 'ReAcT'];

    const outcomes = await Promise.allSettled(names.map((name) => create(name, 'Frontend')));

    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    for (const outcome of outcomes) {
      if (outcome.status === 'rejected') expect(outcome.reason).toBeInstanceOf(DuplicateSkillError);
    }
    await expect(SkillModel.countDocuments()).resolves.toBe(1);
  });

  it('find a record whatever the letter case, when the query uses the same rule', async () => {
    await create('TypeScript', 'Languages');

    const found = await SkillModel.find({ name: 'TYPESCRIPT', category: 'languages' })
      .collation(caseInsensitiveCollation())
      .lean();
    const foundWithoutRule = await SkillModel.find({ name: 'TYPESCRIPT' }).lean();

    expect(found).toHaveLength(1);
    expect(foundWithoutRule).toHaveLength(0);
  });
});
