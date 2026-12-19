import { describe, expect, it } from 'vitest';

import { ipGuardGroupOf } from './guard-auth-operations';

describe('ipGuardGroupOf', () => {
  it('counts the anonymous account operations of the editors', () => {
    expect(ipGuardGroupOf('login', false)).toBe('login');
    expect(ipGuardGroupOf('forgotPassword', false)).toBe('account');
    expect(ipGuardGroupOf('resetPassword', false)).toBe('token');
    expect(ipGuardGroupOf('create', false)).toBe('account');
  });

  it('does not count what a signed-in editor does', () => {
    expect(ipGuardGroupOf('create', true)).toBeUndefined();
    expect(ipGuardGroupOf('update', true)).toBeUndefined();
    expect(ipGuardGroupOf('read', false)).toBeUndefined();
  });
});
