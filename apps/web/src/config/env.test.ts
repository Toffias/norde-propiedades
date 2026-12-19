import { describe, expect, it } from 'vitest';

import { isWeakSecret, parseEnv } from './env';

const STRONG = 'f3Kq9xP2vL7mN4tR8wY1zB6cD0hJ5sG2';

function env(overrides: Record<string, string | undefined>) {
  return {
    DATABASE_URL: 'postgres://norde:norde@localhost:5432/norde',
    NEXT_PUBLIC_SERVER_URL: 'http://localhost:3000',
    PAYLOAD_SECRET: STRONG,
    ...overrides,
  };
}

describe('isWeakSecret', () => {
  it('flags the old .env.example value, placeholders and repetitive strings', () => {
    expect(isWeakSecret('cambiar-por-un-secreto-largo-y-aleatorio')).toBe(true);
    expect(isWeakSecret('changeme-changeme-changeme-changeme')).toBe(true);
    expect(isWeakSecret('a'.repeat(40))).toBe(true);
    expect(isWeakSecret('1234'.repeat(10))).toBe(true);
  });

  it('accepts a random secret', () => {
    expect(isWeakSecret(STRONG)).toBe(false);
  });
});

describe('parseEnv', () => {
  it('rejects the old example PAYLOAD_SECRET in production', () => {
    expect(() =>
      parseEnv(
        env({ NODE_ENV: 'production', PAYLOAD_SECRET: 'cambiar-por-un-secreto-largo-y-aleatorio' }),
      ),
    ).toThrow(/PAYLOAD_SECRET/);
  });

  it('rejects an empty PAYLOAD_SECRET, the new example value', () => {
    expect(() => parseEnv(env({ PAYLOAD_SECRET: '' }))).toThrow(/PAYLOAD_SECRET/);
  });

  it('accepts a strong secret in production', () => {
    expect(parseEnv(env({ NODE_ENV: 'production', STORAGE_DRIVER: 'local' })).PAYLOAD_SECRET).toBe(
      STRONG,
    );
  });

  it('keeps accepting a weak secret outside production, for local setups', () => {
    const secret = 'cambiar-por-un-secreto-largo-y-aleatorio';
    expect(parseEnv(env({ PAYLOAD_SECRET: secret })).PAYLOAD_SECRET).toBe(secret);
  });

  it('defaults the chat limit to 40 messages per 10 minutes and reads it from the env', () => {
    expect(parseEnv(env({})).CHAT_MESSAGES_PER_10_MIN).toBe(40);
    expect(parseEnv(env({ CHAT_MESSAGES_PER_10_MIN: '60' })).CHAT_MESSAGES_PER_10_MIN).toBe(60);
    expect(() => parseEnv(env({ CHAT_MESSAGES_PER_10_MIN: '0' }))).toThrow(
      /CHAT_MESSAGES_PER_10_MIN/,
    );
  });

  it('defaults the daily chat limits to 150 messages and 10 new conversations, read from the env', () => {
    const defaults = parseEnv(env({}));
    expect(defaults.CHAT_MESSAGES_PER_DAY).toBe(150);
    expect(defaults.CHAT_NEW_SESSIONS_PER_DAY).toBe(10);
    const custom = parseEnv(
      env({ CHAT_MESSAGES_PER_DAY: '5000', CHAT_NEW_SESSIONS_PER_DAY: '500' }),
    );
    expect(custom.CHAT_MESSAGES_PER_DAY).toBe(5000);
    expect(custom.CHAT_NEW_SESSIONS_PER_DAY).toBe(500);
    expect(() => parseEnv(env({ CHAT_NEW_SESSIONS_PER_DAY: '0' }))).toThrow(
      /CHAT_NEW_SESSIONS_PER_DAY/,
    );
  });
});

describe('IP guard variables', () => {
  it('defaults to the ADR 0063 limits, on and behind a proxy', () => {
    const parsed = parseEnv(env({}));

    expect(parsed).toMatchObject({
      IP_GUARD_ENABLED: true,
      IP_GUARD_TRUST_PROXY: true,
      IP_GUARD_EXEMPT_IPS: [],
      IP_GUARD_BLOCK_MINUTES: 60,
      IP_GUARD_LOGIN: { max: 10, windowMs: 300_000 },
      IP_GUARD_ACCOUNT: { max: 5, windowMs: 3_600_000 },
      IP_GUARD_TOKEN: { max: 5, windowMs: 600_000 },
      IP_GUARD_FORMS: { max: 5, windowMs: 3_600_000 },
    });
  });

  it('reads limits as max/seconds and the exempt IPs and ranges', () => {
    const parsed = parseEnv(
      env({
        IP_GUARD_ENABLED: 'false',
        IP_GUARD_FORMS: '20/600',
        IP_GUARD_EXEMPT_IPS: '203.0.113.7, 2001:db8::/48',
      }),
    );

    expect(parsed.IP_GUARD_ENABLED).toBe(false);
    expect(parsed.IP_GUARD_FORMS).toEqual({ max: 20, windowMs: 600_000 });
    expect(parsed.IP_GUARD_EXEMPT_IPS).toEqual(['203.0.113.7', '2001:db8::/48']);
  });

  it('rejects a malformed limit or exempt entry', () => {
    expect(() => parseEnv(env({ IP_GUARD_LOGIN: '10 por minuto' }))).toThrow(/IP_GUARD_LOGIN/);
    expect(() => parseEnv(env({ IP_GUARD_LOGIN: '0/60' }))).toThrow(/IP_GUARD_LOGIN/);
    expect(() => parseEnv(env({ IP_GUARD_EXEMPT_IPS: '10.0.0.0/40' }))).toThrow(
      /IP_GUARD_EXEMPT_IPS/,
    );
  });
});
