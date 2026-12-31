import { describe, expect, it } from 'vitest';
import { SKILL_LEVELS, SKILL_LIMITS } from '#modules/skills/skills.model';
import { SKILL_REQUEST_LEVELS, SKILL_REQUEST_LIMITS } from '#modules/skills/skills.schema';

describe('the request rules and the data rules', () => {
  it('state the same limits and levels', () => {
    expect(SKILL_REQUEST_LIMITS).toEqual(SKILL_LIMITS);
    expect(SKILL_REQUEST_LEVELS).toEqual(SKILL_LEVELS);
  });
});
