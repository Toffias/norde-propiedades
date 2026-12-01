import { describe, expect, it } from 'vitest';

import { CHAT_LIMIT_MONITORING, chatLimitValue, createChatLimits } from './chat-limits';

const HOUR = 3_600_000;

describe('createChatLimits', () => {
  it('stops an IP that writes too fast and lets it back after 10 minutes', () => {
    let now = 0;
    const limits = createChatLimits(
      { messagesPer10Min: 2, messagesPerDay: 100, newSessionsPerDay: 10 },
      () => now,
    );
    expect([limits.checkMessage('a'), limits.checkMessage('a')]).toEqual([undefined, undefined]);
    expect(limits.checkMessage('a')).toBe('messages_per_10_min');
    expect(limits.checkMessage('b')).toBeUndefined();
    now += 10 * 60_000;
    expect(limits.checkMessage('a')).toBeUndefined();
  });

  it('uses the configured daily message limit, counted over 24 hours', () => {
    let now = 0;
    const limits = createChatLimits(
      { messagesPer10Min: 100, messagesPerDay: 3, newSessionsPerDay: 10 },
      () => now,
    );
    for (let i = 0; i < 3; i += 1) {
      expect(limits.checkMessage('a')).toBeUndefined();
      now += HOUR;
    }
    expect(limits.checkMessage('a')).toBe('messages_per_day');
    now = 24 * HOUR;
    expect(limits.checkMessage('a')).toBeUndefined();
  });

  it('uses the configured limit of new conversations per day', () => {
    let now = 0;
    const limits = createChatLimits(
      { messagesPer10Min: 100, messagesPerDay: 100, newSessionsPerDay: 2 },
      () => now,
    );
    expect([limits.allowNewSession('a'), limits.allowNewSession('a')]).toEqual([true, true]);
    expect(limits.allowNewSession('a')).toBe(false);
    expect(limits.allowNewSession('b')).toBe(true);
    now += 24 * HOUR;
    expect(limits.allowNewSession('a')).toBe(true);
  });

  it('allows many conversations a day when configured high, as in UAT tests', () => {
    const limits = createChatLimits(
      { messagesPer10Min: 1000, messagesPerDay: 5000, newSessionsPerDay: 500 },
      () => 0,
    );
    const results = Array.from({ length: 50 }, () => limits.allowNewSession('a'));
    expect(results.every(Boolean)).toBe(true);
  });
});

describe('chat limits in the panel monitoring', () => {
  const config = { messagesPer10Min: 40, messagesPerDay: 150, newSessionsPerDay: 10 };

  it('maps each cut to the limit and value of its variable', () => {
    expect(CHAT_LIMIT_MONITORING).toEqual({
      messages_per_10_min: 'web_ip_per_10_min',
      messages_per_day: 'web_ip_per_day',
      new_sessions_per_day: 'web_ip_new_sessions_per_day',
    });
    expect(chatLimitValue('messages_per_10_min', config)).toBe(40);
    expect(chatLimitValue('messages_per_day', config)).toBe(150);
    expect(chatLimitValue('new_sessions_per_day', config)).toBe(10);
  });
});
