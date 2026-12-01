import { RecordAiLimitHit, ReceiveInboundMessages } from '@norde/core/conversations';
import { RecordingMessenger } from '@norde/core/conversations/testing';
import { Actor } from '@norde/core/shared';
import { FixedClock } from '@norde/core/shared/testing';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { useTestDatabase } from '../../test/database';
import { aiLimitHits, conversations } from '../db/schema';
import { UuidV7IdGenerator } from '../shared/uuid-v7-id-generator';

import { createConversationsUnitOfWork } from './conversations-unit-of-work';
import { DrizzleAiMonitoringQuery } from './drizzle-ai-monitoring';
import { DrizzleClientConversationErasure } from './drizzle-client-conversation-erasure';

const HOUR = 3_600_000;
const db = useTestDatabase();
const clock = new FixedClock('2026-12-01T15:10:00Z');
const ids = new UuidV7IdGenerator();
const uow = createConversationsUnitOfWork(db, { ids, clock });
const query = new DrizzleAiMonitoringQuery(db);
const recorder = Actor.system('agent-ia', ['ai-monitoring:record', 'conversations:*']);
const recordHit = new RecordAiLimitHit({ uow, ids, clock });

async function hit(input: Parameters<RecordAiLimitHit['execute']>[0]) {
  const result = await recordHit.execute(input, recorder);
  if (result.isErr()) throw new Error(result.error.type);
}

async function conversationWith(externalId: string, clientId?: string) {
  const id = ids.next();
  await db.insert(conversations).values({
    id,
    channel: 'whatsapp',
    externalId,
    clientId: clientId ?? null,
    status: 'bot',
    startedAt: clock.now(),
    lastActivityAt: clock.now(),
  });
  return id;
}

describe('ai monitoring persistence', () => {
  it('adds up the hits of the same limit, subject and hour in one row', async () => {
    await hit({ limit: 'daily_budget', channel: 'whatsapp', limitValue: 10 });
    clock.advance(20 * 60_000);
    await hit({ limit: 'daily_budget', channel: 'web_chat', limitValue: 10 });
    // Otra hora: otra fila.
    clock.advance(HOUR);
    await hit({ limit: 'daily_budget', limitValue: 30 });

    const rows = await db.select().from(aiLimitHits).orderBy(aiLimitHits.bucketStart);
    expect(rows.map((r) => ({ hits: r.hits, value: r.limitValue }))).toEqual([
      { hits: 2, value: 1000 },
      { hits: 1, value: 3000 },
    ]);
    expect(rows[0]?.firstAt).toEqual(new Date('2026-12-01T15:10:00Z'));
    expect(rows[0]?.lastAt).toEqual(new Date('2026-12-01T15:30:00Z'));
  });

  it('records the contact limit from the inbound decision', async () => {
    const receive = new ReceiveInboundMessages({
      uow,
      ids,
      clock,
      messengers: { whatsapp: new RecordingMessenger() },
      policy: {
        idleResetAfterMs: 24 * HOUR,
        maxInboundAgeMs: 12 * HOUR,
        maxInboundTextChars: 1000,
        usageLimits: {
          whatsapp: { perContactPerHour: 1, perContactPerDay: 10, outboundPerDay: 100 },
        },
      },
    });
    for (const n of [1, 2]) {
      await receive.execute(
        {
          channel: 'whatsapp',
          externalId: '5491140961746',
          messages: [
            {
              channelMessageId: `wamid.mon-${n}`,
              kind: 'text',
              text: `consulta ${n}`,
              sentAt: clock.now(),
              rawType: 'text',
            },
          ],
        },
        recorder,
      );
    }

    const page = await query.listHits({}, { offset: 0, limit: 10, direction: 'desc' });
    expect(page.items).toEqual([
      expect.objectContaining({
        limit: 'contact_per_hour',
        channel: 'whatsapp',
        externalId: '5491140961746',
        limitValue: 1,
        hits: 1,
      }),
    ]);
  });

  it('filters by limit and pages without losing or repeating rows', async () => {
    const conversationIds: string[] = [];
    for (let i = 0; i < 5; i++) {
      const id = await conversationWith(`54911000000${i}`);
      conversationIds.push(id);
      await hit({
        limit: 'contact_per_day',
        channel: 'whatsapp',
        conversationId: id,
        limitValue: 120,
      });
    }
    await hit({ limit: 'web_ip_per_day', visitorIp: '190.12.34.56', limitValue: 150 });

    const seen: string[] = [];
    for (const offset of [0, 2, 4]) {
      const page = await query.listHits(
        { limits: ['contact_per_day'] },
        { offset, limit: 2, direction: 'desc' },
      );
      expect(page.total).toBe(5);
      seen.push(...page.items.map((item) => item.conversationId ?? ''));
    }
    expect(seen.toSorted()).toEqual(conversationIds.toSorted());

    const all = await query.listHits({}, { offset: 0, limit: 10, direction: 'desc' });
    expect(all.total).toBe(6);
    expect(all.items.find((item) => item.limit === 'web_ip_per_day')?.visitor).toBe('190.12.34.x');
  });

  it('counts hits per limit for the last 24 hours and 7 days', async () => {
    await hit({ limit: 'failure_breaker', limitValue: 5 });
    clock.advance(3 * 24 * HOUR);
    await hit({ limit: 'failure_breaker', limitValue: 5 });
    await hit({ limit: 'failure_breaker', limitValue: 5 });

    const now = clock.now().getTime();
    const counts = await query.hitCounts(new Date(now - 24 * HOUR), new Date(now - 7 * 24 * HOUR));

    expect(counts).toEqual([
      { limit: 'failure_breaker', hits24h: 2, hits7d: 3, lastAt: clock.now() },
    ]);
  });

  it('deletes the hits of a conversation when its client data is erased', async () => {
    const clientId = ids.next();
    const id = await conversationWith('5491140961746', clientId);
    await hit({
      limit: 'contact_per_day',
      channel: 'whatsapp',
      conversationId: id,
      limitValue: 120,
    });

    await new DrizzleClientConversationErasure(db).eraseForClients([clientId]);

    expect(await db.select().from(aiLimitHits).where(eq(aiLimitHits.conversationId, id))).toEqual(
      [],
    );
  });

  it('sums usage and reports the limit settings of each app', async () => {
    await uow.run(async (tx) => {
      for (const [kind, cost] of [
        ['turn', 12_000n],
        ['turn', 8000n],
        ['failed_turn', 5000n],
        ['transcription', 3000n],
      ] as const) {
        await tx.monitoring.recordUsage({
          id: ids.next(),
          channel: 'whatsapp',
          kind,
          costMicroUsd: cost,
          inputTokens: 0,
          cachedInputTokens: 0,
          outputTokens: 0,
          at: clock.now(),
        });
      }
      await tx.monitoring.reportLimitSettings('agent', { daily_budget: 1000 }, clock.now());
      await tx.monitoring.reportLimitSettings('agent', { daily_budget: 3000 }, clock.now());
    });

    expect(await query.usageSince(new Date(clock.now().getTime() - HOUR))).toEqual({
      costMicroUsd: 28_000n,
      turns: 2,
      failedTurns: 1,
      transcriptions: 1,
    });
    expect(await query.usageSince(new Date(clock.now().getTime() + HOUR))).toEqual(
      expect.objectContaining({ costMicroUsd: 0n, turns: 0 }),
    );
    expect(await query.limitSettings()).toEqual([
      { source: 'agent', values: { daily_budget: 3000 }, reportedAt: clock.now() },
    ]);
  });
});
