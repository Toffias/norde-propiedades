import { describe, expect, it, vi } from 'vitest';

import type { IpGuardDecision, RequestIpGuard } from '../../lib/ip-guard';
import { guardAuthRequest, isLoginRequest } from './auth-request-guard';

const ORIGIN = 'https://gestion.norde.test';

function request(path: string, method = 'POST') {
  return new Request(`${ORIGIN}/api/auth${path}`, { method });
}

function setup(decision: IpGuardDecision = { allowed: true }) {
  const guard: RequestIpGuard = { hit: vi.fn(() => decision), check: vi.fn(() => decision) };
  const handle = vi.fn(() => Promise.resolve(new Response('ok')));
  return { guard, handle };
}

describe('isLoginRequest', () => {
  it('counts the sign-in and every second factor step', () => {
    for (const path of [
      '/sign-in/email',
      '/two-factor/verify-totp',
      '/two-factor/verify-otp',
      '/two-factor/verify-backup-code',
      '/two-factor/send-otp',
    ]) {
      expect(isLoginRequest(request(path))).toBe(true);
    }
  });

  it('does not count reading the session nor signing out', () => {
    expect(isLoginRequest(request('/get-session', 'GET'))).toBe(false);
    expect(isLoginRequest(request('/sign-out'))).toBe(false);
    expect(isLoginRequest(request('/sign-in/email', 'GET'))).toBe(false);
  });
});

describe('guardAuthRequest', () => {
  it('counts a sign-in in the login group and hands it to Better Auth', async () => {
    const { guard, handle } = setup();
    const response = await guardAuthRequest(request('/sign-in/email'), { guard, handle });

    expect(await response.text()).toBe('ok');
    expect(guard.hit).toHaveBeenCalledWith(expect.any(Headers), 'login');
    expect(guard.check).not.toHaveBeenCalled();
  });

  it('only checks the block for other requests', async () => {
    const { guard, handle } = setup();
    await guardAuthRequest(request('/get-session', 'GET'), { guard, handle });

    expect(guard.check).toHaveBeenCalled();
    expect(guard.hit).not.toHaveBeenCalled();
  });

  it('answers 403 to a blocked IP without reaching Better Auth', async () => {
    const { guard, handle } = setup({ allowed: false, retryAfterSeconds: 3600 });
    const response = await guardAuthRequest(request('/sign-in/email'), { guard, handle });

    expect(response.status).toBe(403);
    expect(response.headers.get('retry-after')).toBe('3600');
    expect(await response.json()).toMatchObject({ code: 'IP_BLOCKED' });
    expect(handle).not.toHaveBeenCalled();
  });
});
