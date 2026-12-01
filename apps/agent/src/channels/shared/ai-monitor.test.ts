import { err, ok, Actor } from '@norde/core/shared';
import { pino } from 'pino';
import { describe, expect, it } from 'vitest';

import { createAiMonitor } from './ai-monitor';

const actor = Actor.system('agent-ia', ['ai-monitoring:record']);
const CONVERSATION = '00000000-0000-7000-8000-0000000000a1';

function setup(outcome: 'ok' | 'err' | 'throw') {
  const logs: string[] = [];
  const calls: unknown[] = [];
  const execute = (input: unknown) => {
    calls.push(input);
    if (outcome === 'throw') return Promise.reject(new Error('db down'));
    return Promise.resolve(outcome === 'ok' ? ok(undefined) : err({ type: 'Forbidden' as const }));
  };
  const monitor = createAiMonitor({
    recordLimitHit: { execute },
    recordUsage: { execute },
    actor,
    limits: { daily_budget: 30, failure_breaker: 5 },
    logger: pino({ level: 'info' }, { write: (line: string) => logs.push(line) }),
  });
  return { monitor, logs, calls };
}

describe('createAiMonitor', () => {
  it('sends the limit with the value it has in the .env', async () => {
    const ctx = setup('ok');

    await ctx.monitor.limitHit('daily_budget', 'whatsapp', CONVERSATION);

    expect(ctx.calls).toEqual([
      { limit: 'daily_budget', channel: 'whatsapp', conversationId: CONVERSATION, limitValue: 30 },
    ]);
    expect(ctx.logs).toEqual([]);
  });

  it('sends the tokens of a turn', async () => {
    const ctx = setup('ok');

    await ctx.monitor.usage('web_chat', 'turn', 0.01, {
      requests: 1,
      inputTokens: 900,
      cachedInputTokens: 300,
      outputTokens: 50,
      reasoningTokens: 0,
    });

    expect(ctx.calls).toEqual([
      {
        channel: 'web_chat',
        kind: 'turn',
        costUsd: 0.01,
        inputTokens: 900,
        cachedInputTokens: 300,
        outputTokens: 50,
      },
    ]);
  });

  it('logs a rejected entry without failing the turn', async () => {
    const ctx = setup('err');

    await expect(ctx.monitor.usage('whatsapp', 'transcription', 0.003)).resolves.toBeUndefined();

    expect(ctx.logs.join()).toContain('AI monitoring rejected an entry');
  });

  it('logs an unexpected failure without failing the turn', async () => {
    const ctx = setup('throw');

    await expect(
      ctx.monitor.limitHit('failure_breaker', 'web_chat', CONVERSATION),
    ).resolves.toBeUndefined();

    expect(ctx.logs.join()).toContain('db down');
  });
});
