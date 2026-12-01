import { describe, expect, it } from 'vitest';

import {
  AI_LIMITS,
  AI_LIMIT_DEFINITIONS,
  limitHitBucket,
  limitHitSubject,
  limitsOf,
  limitValueOf,
  maskExternalId,
  maskIp,
  usageLimitHit,
  usdToMicros,
} from './ai-monitoring';

describe('ai monitoring', () => {
  it('maps every usage reason to the limit whose variable configures it', () => {
    expect(usageLimitHit('contact_hour', 'whatsapp')).toBe('contact_per_hour');
    expect(usageLimitHit('contact_day', 'web_chat')).toBe('contact_per_day');
    expect(usageLimitHit('channel_day', 'whatsapp')).toBe('whatsapp_outbound_per_day');
    expect(usageLimitHit('channel_day', 'web_chat')).toBe('web_chat_replies_per_day');
  });

  it('splits the limits by the app that configures them', () => {
    expect(limitsOf('web')).toEqual([
      'web_ip_per_10_min',
      'web_ip_per_day',
      'web_ip_new_sessions_per_day',
    ]);
    expect(limitsOf('agent')).toHaveLength(AI_LIMITS.length - 3);
    expect(AI_LIMIT_DEFINITIONS.daily_budget.variable).toBe('AGENT_DAILY_BUDGET_USD');
  });

  it('groups hits by the hour they happened', () => {
    expect(limitHitBucket(new Date('2026-12-01T14:59:59.999Z'))).toEqual(
      new Date('2026-12-01T14:00:00.000Z'),
    );
  });

  it('keys the subject by conversation, then visitor, else global', () => {
    expect(limitHitSubject({ conversationId: 'c1', visitor: null })).toBe('c1');
    expect(limitHitSubject({ conversationId: null, visitor: '1.2.3.x' })).toBe('1.2.3.x');
    expect(limitHitSubject({ conversationId: null, visitor: null })).toBe('');
  });

  it('masks the last part of an IP', () => {
    expect(maskIp('190.12.34.56')).toBe('190.12.34.x');
    expect(maskIp('::ffff:10.0.0.7')).toBe('10.0.0.x');
    expect(maskIp('2800:810:4a3:1::5')).toBe('2800:810:4a3:…');
    expect(maskIp('')).toBe('desconocido');
    expect(maskIp('nonsense')).toBe('desconocido');
  });

  it('shows only the last 4 digits of a phone', () => {
    expect(maskExternalId('+5491140961746')).toBe('••••1746');
    expect(maskExternalId('123')).toBe('••••');
  });

  it('stores costs in micro dollars and budgets in cents', () => {
    expect(usdToMicros(0.012345)).toBe(12_345n);
    expect(usdToMicros(-1)).toBe(0n);
    expect(usdToMicros(Number.NaN)).toBe(0n);
    expect(limitValueOf('daily_budget', 12.5)).toBe(1250);
    expect(limitValueOf('contact_per_day', 120)).toBe(120);
  });
});
