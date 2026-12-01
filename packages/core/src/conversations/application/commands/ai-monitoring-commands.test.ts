import { describe, expect, it } from 'vitest';

import { Actor } from '../../../shared';
import { FixedClock, SequentialIdGenerator } from '../../../shared/testing';
import { InMemoryConversationsUnitOfWork } from '../../testing';

import { RecordAiLimitHit } from './record-ai-limit-hit';
import { RecordAiUsage } from './record-ai-usage';
import { ReportAiLimitSettings } from './report-ai-limit-settings';

const recorder = Actor.system('agent-ia', ['ai-monitoring:record']);
const stranger = Actor.system('web', ['properties:read']);
const CONVERSATION = '00000000-0000-7000-8000-0000000000a1';

function setup() {
  const uow = new InMemoryConversationsUnitOfWork();
  const clock = new FixedClock('2026-12-01T15:30:00Z');
  const ids = new SequentialIdGenerator();
  return {
    uow,
    hit: new RecordAiLimitHit({ uow, ids, clock }),
    usage: new RecordAiUsage({ uow, ids, clock }),
    settings: new ReportAiLimitSettings({ uow, clock }),
  };
}

describe('RecordAiLimitHit', () => {
  it('records the budget in cents and the moment it happened', async () => {
    const ctx = setup();

    const result = await ctx.hit.execute(
      { limit: 'daily_budget', channel: 'whatsapp', limitValue: 12.5 },
      recorder,
    );

    expect(result.ok).toBe(true);
    expect(ctx.uow.monitoring.hits).toEqual([
      expect.objectContaining({
        limit: 'daily_budget',
        channel: 'whatsapp',
        conversationId: null,
        visitor: null,
        limitValue: 1250,
        at: new Date('2026-12-01T15:30:00Z'),
      }),
    ]);
  });

  it('masks the visitor IP before storing it', async () => {
    const ctx = setup();

    await ctx.hit.execute(
      { limit: 'web_ip_per_day', visitorIp: '190.12.34.56', limitValue: 150 },
      recorder,
    );

    expect(ctx.uow.monitoring.hits[0]?.visitor).toBe('190.12.34.x');
  });

  it('ties the hit to the conversation', async () => {
    const ctx = setup();

    await ctx.hit.execute(
      { limit: 'failure_breaker', conversationId: CONVERSATION, limitValue: 5 },
      recorder,
    );

    expect(ctx.uow.monitoring.hits[0]?.conversationId).toBe(CONVERSATION);
  });

  it('rejects an unknown limit', async () => {
    const ctx = setup();

    const result = await ctx.hit.execute(
      // @ts-expect-error -- un tope que no existe: lo frena el contract.
      { limit: 'nope', limitValue: 1 },
      recorder,
    );

    expect(result.isErr() && result.error.type).toBe('InvalidInput');
    expect(ctx.uow.monitoring.hits).toEqual([]);
  });

  it('rejects a malformed conversation id', async () => {
    const ctx = setup();

    const result = await ctx.hit.execute(
      { limit: 'failure_breaker', conversationId: 'not-a-uuid', limitValue: 5 },
      recorder,
    );

    expect(result.ok).toBe(false);
  });

  it('requires the record permission', async () => {
    const ctx = setup();

    const result = await ctx.hit.execute({ limit: 'daily_budget', limitValue: 10 }, stranger);

    expect(result).toEqual({ ok: false, error: { type: 'Forbidden' } });
  });
});

describe('RecordAiUsage', () => {
  it('stores the estimated cost in micro dollars', async () => {
    const ctx = setup();

    const result = await ctx.usage.execute(
      {
        channel: 'web_chat',
        kind: 'turn',
        costUsd: 0.0123,
        inputTokens: 12_000,
        cachedInputTokens: 8000,
        outputTokens: 400,
      },
      recorder,
    );

    expect(result.ok).toBe(true);
    expect(ctx.uow.monitoring.usage).toEqual([
      expect.objectContaining({
        channel: 'web_chat',
        kind: 'turn',
        costMicroUsd: 12_300n,
        inputTokens: 12_000,
        cachedInputTokens: 8000,
        outputTokens: 400,
      }),
    ]);
  });

  it('defaults the tokens of a transcription to zero', async () => {
    const ctx = setup();

    await ctx.usage.execute(
      { channel: 'whatsapp', kind: 'transcription', costUsd: 0.003 },
      recorder,
    );

    expect(ctx.uow.monitoring.usage[0]).toEqual(
      expect.objectContaining({ costMicroUsd: 3000n, inputTokens: 0, outputTokens: 0 }),
    );
  });

  it('rejects a negative cost', async () => {
    const ctx = setup();

    const result = await ctx.usage.execute(
      { channel: 'whatsapp', kind: 'turn', costUsd: -1 },
      recorder,
    );

    expect(result.ok).toBe(false);
  });

  it('requires the record permission', async () => {
    const ctx = setup();

    const result = await ctx.usage.execute(
      { channel: 'whatsapp', kind: 'turn', costUsd: 0.01 },
      stranger,
    );

    expect(result).toEqual({ ok: false, error: { type: 'Forbidden' } });
  });
});

describe('ReportAiLimitSettings', () => {
  it('keeps only the limits of the reporting app, the budget in cents', async () => {
    const ctx = setup();

    const result = await ctx.settings.execute(
      {
        source: 'agent',
        values: { daily_budget: 30, contact_per_day: 120, web_ip_per_day: 150 },
      },
      recorder,
    );

    expect(result.ok).toBe(true);
    expect(ctx.uow.monitoring.settings.get('agent')).toEqual({
      values: { daily_budget: 3000, contact_per_day: 120 },
      at: new Date('2026-12-01T15:30:00Z'),
    });
  });

  it('rejects an unknown source', async () => {
    const ctx = setup();

    const result = await ctx.settings.execute(
      // @ts-expect-error -- una app que no existe: lo frena el contract.
      { source: 'gestion', values: {} },
      recorder,
    );

    expect(result.ok).toBe(false);
  });

  it('requires the record permission', async () => {
    const ctx = setup();

    const result = await ctx.settings.execute({ source: 'web', values: {} }, stranger);

    expect(result).toEqual({ ok: false, error: { type: 'Forbidden' } });
  });
});
