import {
  AI_LIMITS,
  AI_LIMIT_SOURCES,
  CONVERSATION_CHANNELS,
  type AiLimit,
  type AiLimitHitEntry,
  type AiLimitHitFilter,
  type AiLimitHitRow,
  type AiLimitSource,
  type AiMonitoringLog,
  type AiMonitoringQuery,
  type AiUsageEntry,
  limitHitBucket,
  limitHitSubject,
  type ConversationChannel,
} from '@norde/core/conversations';
import type { PageSlice } from '@norde/core/shared';
import { and, asc, count, desc, eq, gt, gte, inArray, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';

import type { DbExecutor } from '../db/executor';
import { fromJsonb, toJsonb } from '../db/json';
import {
  aiLimitHits,
  aiLimitSettings,
  aiUsage,
  conversationMessages,
  conversations,
} from '../db/schema';

const LimitSchema = z.enum(AI_LIMITS);
const ChannelSchema = z.enum(CONVERSATION_CHANNELS).nullable();
const SettingsValuesSchema = z.partialRecord(LimitSchema, z.number());

/** Escribe el monitoreo del agente dentro de la transacción de la unidad de trabajo (ADR 0058). */
export class DrizzleAiMonitoringLog implements AiMonitoringLog {
  constructor(private readonly db: DbExecutor) {}

  async recordLimitHit(entry: AiLimitHitEntry): Promise<void> {
    await this.db
      .insert(aiLimitHits)
      .values({
        id: entry.id,
        limitKey: entry.limit,
        channel: entry.channel,
        conversationId: entry.conversationId,
        visitor: entry.visitor,
        subjectKey: limitHitSubject(entry),
        bucketStart: limitHitBucket(entry.at),
        limitValue: entry.limitValue,
        firstAt: entry.at,
        lastAt: entry.at,
      })
      .onConflictDoUpdate({
        target: [aiLimitHits.limitKey, aiLimitHits.subjectKey, aiLimitHits.bucketStart],
        set: {
          hits: sql`${aiLimitHits.hits} + 1`,
          lastAt: entry.at,
          limitValue: entry.limitValue,
        },
      });
  }

  async recordUsage(entry: AiUsageEntry): Promise<void> {
    await this.db.insert(aiUsage).values({
      id: entry.id,
      occurredAt: entry.at,
      channel: entry.channel,
      kind: entry.kind,
      costMicroUsd: entry.costMicroUsd,
      inputTokens: entry.inputTokens,
      cachedInputTokens: entry.cachedInputTokens,
      outputTokens: entry.outputTokens,
    });
  }

  async reportLimitSettings(
    source: AiLimitSource,
    values: Readonly<Partial<Record<AiLimit, number>>>,
    at: Date,
  ): Promise<void> {
    await this.db
      .insert(aiLimitSettings)
      .values({ source, values: toJsonb(values), reportedAt: at })
      .onConflictDoUpdate({
        target: aiLimitSettings.source,
        set: { values: toJsonb(values), reportedAt: at },
      });
  }
}

/** Lecturas de la pantalla "Logs de IA". */
export class DrizzleAiMonitoringQuery implements AiMonitoringQuery {
  constructor(private readonly db: DbExecutor) {}

  async usageSince(since: Date) {
    const [row] = await this.db
      .select({
        cost: sql<string>`coalesce(sum(${aiUsage.costMicroUsd}), 0)::text`,
        turns: sql<number>`count(*) filter (where ${aiUsage.kind} = 'turn')::int`,
        failedTurns: sql<number>`count(*) filter (where ${aiUsage.kind} = 'failed_turn')::int`,
        transcriptions: sql<number>`count(*) filter (where ${aiUsage.kind} = 'transcription')::int`,
      })
      .from(aiUsage)
      .where(gte(aiUsage.occurredAt, since));
    return {
      costMicroUsd: BigInt(row?.cost ?? '0'),
      turns: row?.turns ?? 0,
      failedTurns: row?.failedTurns ?? 0,
      transcriptions: row?.transcriptions ?? 0,
    };
  }

  async outboundSince(since: Date) {
    // Mismo criterio que el tope diario del canal (`countOutboundSince`).
    const rows = await this.db
      .select({ channel: conversationMessages.channel, n: count() })
      .from(conversationMessages)
      .where(
        and(eq(conversationMessages.direction, 'out'), gt(conversationMessages.recordedAt, since)),
      )
      .groupBy(conversationMessages.channel);
    const totals: Partial<Record<ConversationChannel, number>> = {};
    for (const row of rows) {
      const channel = ChannelSchema.parse(row.channel);
      if (channel !== null) totals[channel] = row.n;
    }
    return totals;
  }

  async hitCounts(since24h: Date, since7d: Date) {
    const rows = await this.db
      .select({
        limit: aiLimitHits.limitKey,
        hits24h: sql<number>`coalesce(sum(${aiLimitHits.hits}) filter (where ${aiLimitHits.lastAt} >= ${since24h}), 0)::int`,
        hits7d: sql<number>`coalesce(sum(${aiLimitHits.hits}), 0)::int`,
        lastAt: sql<Date>`max(${aiLimitHits.lastAt})`.mapWith(aiLimitHits.lastAt),
      })
      .from(aiLimitHits)
      .where(gte(aiLimitHits.lastAt, since7d))
      .groupBy(aiLimitHits.limitKey);
    return rows.map((row) => ({
      limit: LimitSchema.parse(row.limit),
      hits24h: row.hits24h,
      hits7d: row.hits7d,
      lastAt: row.lastAt,
    }));
  }

  async limitSettings() {
    const rows = await this.db.select().from(aiLimitSettings);
    return rows.map((row) => ({
      source: z.enum(AI_LIMIT_SOURCES).parse(row.source),
      values: SettingsValuesSchema.parse(fromJsonb(row.values)),
      reportedAt: row.reportedAt,
    }));
  }

  async listHits(
    filter: AiLimitHitFilter,
    page: { readonly offset: number; readonly limit: number; readonly direction: 'asc' | 'desc' },
  ): Promise<PageSlice<AiLimitHitRow>> {
    const where: SQL | undefined =
      filter.limits && filter.limits.length > 0
        ? inArray(aiLimitHits.limitKey, [...filter.limits])
        : undefined;
    const order = page.direction === 'asc' ? asc : desc;

    const [rows, [total]] = await Promise.all([
      this.db
        .select({
          id: aiLimitHits.id,
          limit: aiLimitHits.limitKey,
          channel: aiLimitHits.channel,
          conversationId: aiLimitHits.conversationId,
          clientId: conversations.clientId,
          externalId: conversations.externalId,
          visitor: aiLimitHits.visitor,
          limitValue: aiLimitHits.limitValue,
          hits: aiLimitHits.hits,
          firstAt: aiLimitHits.firstAt,
          lastAt: aiLimitHits.lastAt,
        })
        .from(aiLimitHits)
        .leftJoin(conversations, eq(conversations.id, aiLimitHits.conversationId))
        .where(where)
        // El id desempata filas de la misma hora: ninguna se repite ni se pierde entre páginas.
        .orderBy(order(aiLimitHits.lastAt), order(aiLimitHits.id))
        .offset(page.offset)
        .limit(page.limit),
      this.db.select({ n: count() }).from(aiLimitHits).where(where),
    ]);

    return {
      items: rows.map((row) => ({
        ...row,
        limit: LimitSchema.parse(row.limit),
        channel: ChannelSchema.parse(row.channel),
      })),
      total: total?.n ?? 0,
    };
  }
}
