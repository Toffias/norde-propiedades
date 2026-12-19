import { describe, expect, it } from 'vitest';

import { mustSetUpTwoFactor, requiresTwoFactor } from './two-factor';

describe('requiresTwoFactor', () => {
  it('is required for administrators only', () => {
    expect(requiresTwoFactor(['agent', 'admin'])).toBe(true);
    expect(requiresTwoFactor(['agent'])).toBe(false);
    expect(requiresTwoFactor([])).toBe(false);
  });
});

describe('mustSetUpTwoFactor', () => {
  it('asks an administrator without it to set it up', () => {
    expect(mustSetUpTwoFactor({ roleKeys: ['admin'], twoFactorEnabled: false })).toBe(true);
  });

  it('lets an administrator who has it, or anyone else, through', () => {
    expect(mustSetUpTwoFactor({ roleKeys: ['admin'], twoFactorEnabled: true })).toBe(false);
    expect(mustSetUpTwoFactor({ roleKeys: ['agent'], twoFactorEnabled: false })).toBe(false);
  });
});
