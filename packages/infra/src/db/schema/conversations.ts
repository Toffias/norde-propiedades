import { sql } from 'drizzle-orm';
import {
  bigint,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { coreSchema } from './core-schema';

export const conversations = coreSchema.table(
  'conversations',
  {
    id: uuid('id').primaryKey(),
    channel: text('channel').notNull(),
    /** Teléfono en WhatsApp, ID de sesión en el web chat. */
    externalId: text('external_id').notNull(),
    contactName: text('contact_name'),
    /** Cliente del módulo clients: solo el ID, sin foreign key entre módulos. */
    clientId: uuid('client_id'),
    status: text('status').notNull(),
    /** Ítems del historial del agente (OpenAI Agents SDK), opacos para el core. */
    agentMemory: jsonb('agent_memory')
      .notNull()
      .default(sql`'[]'::jsonb`),
    searchCriteria: jsonb('search_criteria'),
    /** Últimas propiedades que vio el contacto, opacas para el core (las interpreta el agente). */
    shownProperties: jsonb('shown_properties'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    lastActivityAt: timestamp('last_activity_at', { withTimezone: true }).notNull(),
    /** Nullable hasta el backfill (expand): la `0000` no la tenía. */
    createdBy: text('created_by'),
    updatedBy: text('updated_by'),
  },
  (t) => [
    uniqueIndex('conversations_identity_uq').on(t.channel, t.externalId),
    index('conversations_last_activity_idx').on(t.lastActivityAt),
    index('conversations_client_idx').on(t.clientId),
  ],
);

export const conversationMessages = coreSchema.table(
  'conversation_messages',
  {
    id: uuid('id').primaryKey(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    direction: text('direction').notNull(),
    channel: text('channel').notNull(),
    /** ID del mensaje en el canal (wamid). Clave de idempotencia de los entrantes. */
    channelMessageId: text('channel_message_id'),
    kind: text('kind').notNull(),
    body: jsonb('body').notNull(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex('conversation_messages_channel_message_uq')
      .on(t.channel, t.direction, t.channelMessageId)
      .where(sql`channel_message_id is not null`),
    index('conversation_messages_conversation_idx').on(t.conversationId, t.recordedAt),
    // Topes de uso: conteo de entrantes por conversación y de salientes por canal.
    index('conversation_messages_usage_idx').on(t.channel, t.direction, t.recordedAt),
  ],
);

// Monitoreo del agente de IA (ADR 0058). Telemetría, no datos de negocio: sin auditoría ni
// `created_by`. Las filas de una conversación se borran con ella (supresión).

/** Topes alcanzados: una fila por tope, sujeto y hora, con cuántas veces pasó. */
export const aiLimitHits = coreSchema.table(
  'ai_limit_hits',
  {
    id: uuid('id').primaryKey(),
    limitKey: text('limit_key').notNull(),
    channel: text('channel'),
    conversationId: uuid('conversation_id').references(() => conversations.id, {
      onDelete: 'cascade',
    }),
    /** IP enmascarado del visitante del sitio. */
    visitor: text('visitor'),
    /** La conversación, el visitante o '' (tope global): agrupa las filas junto con la hora. */
    subjectKey: text('subject_key').notNull(),
    bucketStart: timestamp('bucket_start', { withTimezone: true }).notNull(),
    /** Cantidad, o centavos de dólar en el presupuesto. */
    limitValue: bigint('limit_value', { mode: 'number' }).notNull(),
    hits: integer('hits').notNull().default(1),
    firstAt: timestamp('first_at', { withTimezone: true }).notNull(),
    lastAt: timestamp('last_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex('ai_limit_hits_bucket_uq').on(t.limitKey, t.subjectKey, t.bucketStart),
    index('ai_limit_hits_last_at_idx').on(t.lastAt),
    index('ai_limit_hits_limit_last_at_idx').on(t.limitKey, t.lastAt),
    index('ai_limit_hits_conversation_idx').on(t.conversationId),
  ],
);

/** Gasto estimado en OpenAI: cada turno del agente (también los fallidos) y cada transcripción. */
export const aiUsage = coreSchema.table(
  'ai_usage',
  {
    id: uuid('id').primaryKey(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    channel: text('channel').notNull(),
    kind: text('kind').notNull(),
    /** Millonésimas de dólar, estimadas con los precios del `.env` del agente. */
    costMicroUsd: bigint('cost_micro_usd', { mode: 'bigint' }).notNull(),
    inputTokens: integer('input_tokens').notNull().default(0),
    cachedInputTokens: integer('cached_input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
  },
  (t) => [index('ai_usage_occurred_at_idx').on(t.occurredAt)],
);

/** Los valores de los topes con que arrancó cada app (`agent`, `web`). */
export const aiLimitSettings = coreSchema.table('ai_limit_settings', {
  source: text('source').primaryKey(),
  values: jsonb('values').notNull(),
  reportedAt: timestamp('reported_at', { withTimezone: true }).notNull(),
});
