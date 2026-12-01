import { describe, expect, it } from 'vitest';

import { Actor } from '../../../shared';
import { FixedClock } from '../../../shared/testing';
import type { AiLimitHitRow } from '../ports/ai-monitoring-query';
import { FakeAiMonitoringQuery } from '../../testing';

import { GetAiMonitoringSummary } from './get-ai-monitoring-summary';
import { ListAiLimitHits } from './list-ai-limit-hits';

const admin = Actor.user('u-admin', ['ai-monitoring:read']);
const agentUser = Actor.user('u-agent', ['properties:read']);

function setup() {
  const monitoring = new FakeAiMonitoringQuery();
  const clock = new FixedClock('2026-12-01T15:00:00Z');
  return {
    monitoring,
    summary: new GetAiMonitoringSummary({ monitoring, clock }),
    list: new ListAiLimitHits({ monitoring }),
  };
}

describe('GetAiMonitoringSummary', () => {
  it('joins every limit with its variable, reported value and hits', async () => {
    const ctx = setup();
    ctx.monitoring.usage = {
      costMicroUsd: 8_500_000n,
      turns: 640,
      failedTurns: 3,
      transcriptions: 12,
    };
    ctx.monitoring.outbound = { whatsapp: 900, web_chat: 310 };
    ctx.monitoring.counts = [
      { limit: 'daily_budget', hits24h: 4, hits7d: 9, lastAt: new Date('2026-12-01T14:10:00Z') },
    ];
    ctx.monitoring.settings = [
      {
        source: 'agent',
        values: { daily_budget: 1000, contact_per_day: 120 },
        reportedAt: new Date('2026-12-01T08:00:00Z'),
      },
    ];

    const result = await ctx.summary.execute(admin);

    if (!result.ok) throw new Error('expected ok');
    const summary = result.value;
    expect(summary).toEqual(
      expect.objectContaining({
        spentMicroUsd: 8_500_000n,
        turns: 640,
        failedTurns: 3,
        transcriptions: 12,
        whatsappOutbound: 900,
        webChatReplies: 310,
        reportedAt: { agent: '2026-12-01T08:00:00.000Z', web: null },
      }),
    );
    expect(summary.limits).toHaveLength(9);
    expect(summary.limits.find((l) => l.limit === 'daily_budget')).toEqual({
      limit: 'daily_budget',
      source: 'agent',
      variable: 'AGENT_DAILY_BUDGET_USD',
      value: 1000,
      hits24h: 4,
      hits7d: 9,
      lastHitAt: '2026-12-01T14:10:00.000Z',
    });
    // La web todavía no informó sus topes: sin valor y sin choques.
    expect(summary.limits.find((l) => l.limit === 'web_ip_per_day')).toEqual(
      expect.objectContaining({ value: null, hits24h: 0, hits7d: 0, lastHitAt: null }),
    );
    expect(ctx.monitoring.since).toEqual([new Date('2026-11-30T15:00:00Z')]);
  });

  it('requires the read permission', async () => {
    const ctx = setup();

    const result = await ctx.summary.execute(agentUser);

    expect(result).toEqual({ ok: false, error: { type: 'Forbidden' } });
  });
});

describe('ListAiLimitHits', () => {
  const row: AiLimitHitRow = {
    id: 'h1',
    limit: 'contact_per_day',
    channel: 'whatsapp',
    conversationId: 'c1',
    clientId: 'cl1',
    externalId: '+5491140961746',
    visitor: null,
    limitValue: 120,
    hits: 3,
    firstAt: new Date('2026-12-01T14:05:00Z'),
    lastAt: new Date('2026-12-01T14:40:00Z'),
  };

  it('pages in the query and masks the phone', async () => {
    const ctx = setup();
    ctx.monitoring.rows = [row, { ...row, id: 'h2' }, { ...row, id: 'h3' }];

    const result = await ctx.list.execute(
      { page: 2, pageSize: 2, limit: ['contact_per_day'] },
      admin,
    );

    if (!result.ok) throw new Error('expected ok');
    expect(result.value).toEqual({
      items: [
        expect.objectContaining({
          id: 'h3',
          contact: '••••1746',
          clientId: 'cl1',
          firstAt: '2026-12-01T14:05:00.000Z',
          lastAt: '2026-12-01T14:40:00.000Z',
        }),
      ],
      total: 3,
      page: 2,
      pageSize: 2,
    });
    expect(ctx.monitoring.requests).toEqual([
      { filter: { limits: ['contact_per_day'] }, offset: 2, limit: 2, direction: 'desc' },
    ]);
  });

  it('hides the anonymous web chat session id', async () => {
    const ctx = setup();
    ctx.monitoring.rows = [{ ...row, channel: 'web_chat', externalId: 'session-uuid' }];

    const result = await ctx.list.execute({}, admin);

    if (!result.ok) throw new Error('expected ok');
    expect(result.value.items[0]?.contact).toBeNull();
  });

  it('rejects a page size over the maximum', async () => {
    const ctx = setup();

    const result = await ctx.list.execute({ pageSize: 500 }, admin);

    expect(result.isErr() && result.error.type).toBe('InvalidInput');
  });

  it('requires the read permission', async () => {
    const ctx = setup();

    const result = await ctx.list.execute({}, agentUser);

    expect(result).toEqual({ ok: false, error: { type: 'Forbidden' } });
  });
});
