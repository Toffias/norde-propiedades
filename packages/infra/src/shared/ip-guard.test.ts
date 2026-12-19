import { describe, expect, it, vi } from 'vitest';

import {
  IpGuard,
  clientIpFromHeaders,
  ipRateKey,
  parseExemptIps,
  type IpGuardConfig,
} from './ip-guard';

const MINUTE = 60_000;
const CONFIG: IpGuardConfig = {
  enabled: true,
  blockMs: 60 * MINUTE,
  limits: {
    login: { max: 10, windowMs: 5 * MINUTE },
    account: { max: 5, windowMs: 60 * MINUTE },
    token: { max: 5, windowMs: 10 * MINUTE },
    forms: { max: 5, windowMs: 60 * MINUTE },
  },
  exemptIps: [],
};
const IP = '203.0.113.7';

function guardAt(config: Partial<IpGuardConfig> = {}) {
  let now = 1_000_000;
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const guard = new IpGuard({ ...CONFIG, ...config }, { now: () => now, logger });
  return {
    guard,
    logger,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

function hitTimes(guard: IpGuard, times: number, ip = IP, group: 'login' | 'forms' = 'login') {
  return Array.from({ length: times }, () => guard.hit(ip, group).allowed);
}

describe('IpGuard', () => {
  it('allows up to the limit and blocks the request that exceeds it', () => {
    const { guard, logger } = guardAt();
    expect(hitTimes(guard, 10)).toEqual(Array(10).fill(true));

    expect(guard.hit(IP, 'login')).toEqual({ allowed: false, retryAfterSeconds: 3600 });
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ ip: IP, group: 'login', max: 10, windowSeconds: 300 }),
      'IP blocked after exceeding a rate limit',
    );
  });

  it('opens a new window when the previous one ends', () => {
    const { guard, advance } = guardAt();
    hitTimes(guard, 10);
    advance(5 * MINUTE);
    expect(guard.hit(IP, 'login').allowed).toBe(true);
  });

  it('blocks the IP in every group and for unlimited checks until the block ends', () => {
    const { guard, advance } = guardAt();
    hitTimes(guard, 11);

    expect(guard.hit(IP, 'forms').allowed).toBe(false);
    expect(guard.check(IP).allowed).toBe(false);
    advance(30 * MINUTE);
    expect(guard.check(IP)).toEqual({ allowed: false, retryAfterSeconds: 1800 });

    advance(30 * MINUTE);
    expect(guard.check(IP).allowed).toBe(true);
    expect(guard.hit(IP, 'login').allowed).toBe(true);
  });

  it('counts each group on its own', () => {
    const { guard } = guardAt();
    hitTimes(guard, 5, IP, 'forms');
    expect(guard.hit(IP, 'login').allowed).toBe(true);
    expect(guard.hit(IP, 'forms').allowed).toBe(false);
  });

  it('groups IPv6 addresses by their /64', () => {
    const { guard } = guardAt();
    for (let i = 1; i <= 10; i++) guard.hit(`2001:db8:abcd:12::${i}`, 'login');
    expect(guard.hit('2001:db8:abcd:12:ffff::1', 'login').allowed).toBe(false);
    expect(guard.check('2001:db8:abcd:13::1').allowed).toBe(true);
  });

  it('never limits local addresses nor the exempt IPs and ranges', () => {
    const { guard } = guardAt({ exemptIps: ['198.51.100.9', '2001:db8:1::/48'] });
    for (const ip of ['127.0.0.1', '::1', '10.1.2.3', '192.168.0.5', '::ffff:127.0.0.1']) {
      expect(hitTimes(guard, 20, ip)).not.toContain(false);
    }
    expect(hitTimes(guard, 20, '198.51.100.9')).not.toContain(false);
    expect(hitTimes(guard, 20, '2001:db8:1:5::1')).not.toContain(false);
  });

  it('does not limit requests without a valid IP', () => {
    const { guard } = guardAt();
    expect(hitTimes(guard, 20, '')).not.toContain(false);
    expect(hitTimes(guard, 20, 'unknown')).not.toContain(false);
  });

  it('lets everything through when it is turned off', () => {
    const { guard } = guardAt({ enabled: false });
    expect(hitTimes(guard, 20)).not.toContain(false);
  });
});

describe('ipRateKey', () => {
  it('keeps IPv4 and maps IPv4-in-IPv6 to IPv4', () => {
    expect(ipRateKey(' 203.0.113.7 ')).toBe('203.0.113.7');
    expect(ipRateKey('::ffff:203.0.113.7')).toBe('203.0.113.7');
  });

  it('reduces IPv6 to its /64', () => {
    expect(ipRateKey('2001:0db8:abcd:0012::1')).toBe('2001:db8:abcd:12::/64');
    expect(ipRateKey('[2001:db8:abcd:12::1%eth0]')).toBe('2001:db8:abcd:12::/64');
  });
});

describe('clientIpFromHeaders', () => {
  const headers = new Headers({
    'x-forwarded-for': '1.1.1.1, 203.0.113.7',
    'x-real-ip': '9.9.9.9',
  });

  it('takes the last forwarded value, the one the proxy added', () => {
    expect(clientIpFromHeaders(headers, true)).toBe('203.0.113.7');
    expect(clientIpFromHeaders(new Headers({ 'x-real-ip': '9.9.9.9' }), true)).toBe('9.9.9.9');
  });

  it('ignores forwarded headers without a proxy', () => {
    expect(clientIpFromHeaders(headers, false)).toBe('');
  });
});

describe('parseExemptIps', () => {
  it('reads IPs and ranges separated by commas', () => {
    expect(parseExemptIps(' 203.0.113.7, 2001:db8::/48 ,')).toEqual([
      '203.0.113.7',
      '2001:db8::/48',
    ]);
  });

  it('rejects invalid entries', () => {
    expect(() => parseExemptIps('not-an-ip')).toThrow('Invalid exempt IP');
    expect(() => parseExemptIps('10.0.0.0/40')).toThrow('Invalid exempt IP range');
  });
});
