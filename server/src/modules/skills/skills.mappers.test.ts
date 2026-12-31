import { describe, expect, it } from 'vitest';
import { toAdminSkill, toPublicSkillGroup } from '#modules/skills/skills.mappers';

const stored = {
  _id: { toString: () => 'e5f6a7b8c9d0e1f2a3b4c5d6' },
  name: 'TypeScript',
  category: 'Languages',
  createdAt: new Date('2026-10-20T09:40:00Z'),
  updatedAt: new Date('2026-10-20T09:40:00Z'),
  secret: 'CANARY',
};

describe('skill mappers', () => {
  it('give a visitor only the category, name, and level', () => {
    expect(toPublicSkillGroup({ category: 'Languages', skills: [stored] })).toStrictEqual({
      category: 'Languages',
      skills: [{ name: 'TypeScript', level: null }],
    });
  });

  it('give the Admin the contract fields and nothing else', () => {
    expect(toAdminSkill(stored)).toStrictEqual({
      id: 'e5f6a7b8c9d0e1f2a3b4c5d6',
      name: 'TypeScript',
      category: 'Languages',
      level: null,
      createdAt: '2026-10-20T09:40:00.000Z',
      updatedAt: '2026-10-20T09:40:00.000Z',
    });
  });
});
