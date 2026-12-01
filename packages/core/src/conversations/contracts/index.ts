// Contracts del módulo conversations (`@norde/core/conversations/contracts`).
// Los valores de los enums replican los del dominio (un test verifica que coincidan).

import { z } from 'zod';

import { multiValueSchema, pageQuerySchema } from '../../shared/contracts';

export const CONVERSATION_CHANNEL_VALUES = ['whatsapp', 'web_chat'] as const;
export const INBOUND_MESSAGE_KINDS = ['text', 'button', 'audio', 'unsupported'] as const;

export const InboundMessageSchema = z.object({
  /** ID del mensaje en el canal (wamid de WhatsApp): clave de idempotencia. */
  channelMessageId: z.string().min(1).max(200),
  /**
   * `button`: el contacto tocó un botón; `text` es su título. `audio`: un audio, con `text` ya
   * transcrito. `unsupported`: imagen, sticker, ubicación…
   */
  kind: z.enum(INBOUND_MESSAGE_KINDS),
  text: z.string().max(10_000),
  sentAt: z.date(),
  /** Tipo original del canal (ej. `audio`), para el registro. */
  rawType: z.string().min(1).max(40),
  /**
   * En un `button`, el mensaje del canal al que pertenecía el botón. Si no es la última respuesta
   * enviada, el contacto tocó un botón de un mensaje viejo.
   */
  replyTo: z.string().min(1).max(200).optional(),
});

/** Largo máximo del nombre del contacto: el canal recorta el que le llega (perfil de WhatsApp). */
export const MAX_CONTACT_NAME_LENGTH = 120;
/** Mensajes por llamada a `ReceiveInboundMessages`: el canal parte un lote más grande. */
export const MAX_INBOUND_MESSAGES_PER_CALL = 50;

export const ReceiveInboundMessagesInputSchema = z.object({
  channel: z.enum(CONVERSATION_CHANNEL_VALUES),
  externalId: z.string().trim().min(1).max(200),
  contactName: z.string().trim().max(MAX_CONTACT_NAME_LENGTH).optional(),
  messages: z.array(InboundMessageSchema).min(1).max(MAX_INBOUND_MESSAGES_PER_CALL),
});

export type InboundMessage = z.infer<typeof InboundMessageSchema>;

export const TranscribeAudioMessageInputSchema = z.object({
  /** ID del archivo en el canal (el media ID de WhatsApp). */
  mediaId: z.string().trim().min(1).max(200),
});

export type TranscribeAudioMessageInput = z.input<typeof TranscribeAudioMessageInputSchema>;
export type ReceiveInboundMessagesInput = z.input<typeof ReceiveInboundMessagesInputSchema>;

export const OutboundMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string().min(1).max(4096) }),
  z.object({
    type: z.literal('image'),
    imageUrl: z.url({ protocol: /^https$/ }),
    caption: z.string().max(1024).optional(),
  }),
  z.object({
    type: z.literal('buttons'),
    text: z.string().min(1).max(1024),
    /** Foto de encabezado (WhatsApp la muestra arriba del texto y los botones). */
    imageUrl: z.url({ protocol: /^https$/ }).optional(),
    buttons: z
      .array(z.object({ id: z.string().min(1).max(256), title: z.string().min(1).max(20) }))
      .min(1)
      .max(3),
  }),
]);

/** Un mensaje de respuesta. Cada canal lo traduce a su formato. */
export type OutboundMessage = z.infer<typeof OutboundMessageSchema>;

/**
 * Qué hacer con los mensajes recibidos. Lo decide el core; el canal solo lo ejecuta.
 * - `ignore`: eran repetidos o viejos.
 * - `silent`: se registran pero no se responde (acuse, tope global, conversación tomada).
 * - `notice`: se responde un aviso fijo del canal (contenido no soportado, tope del contacto).
 * - `agent`: responde el agente de IA con `userText`.
 */
export type ReplyPlan =
  | { readonly action: 'ignore' }
  | {
      readonly action: 'silent';
      readonly reason: 'acknowledgement' | 'handed_off' | 'channel_limit';
    }
  | { readonly action: 'notice'; readonly notice: 'unsupported_content' | 'contact_limit' }
  | { readonly action: 'agent'; readonly userText: string };

export interface ReceiveInboundMessagesOutput {
  readonly conversationId: string;
  /** Identidad del contacto en el canal (el número en WhatsApp). */
  readonly externalId: string;
  readonly contactName: string | undefined;
  readonly clientId: string | undefined;
  /** Memoria del agente para este turno (vacía si se reinició por inactividad). */
  readonly agentMemory: readonly unknown[];
  readonly searchCriteria: unknown;
  /** Últimas propiedades que vio el contacto (se conservan tras el reinicio por inactividad). */
  readonly shownProperties: unknown;
  readonly memoryReset: boolean;
  readonly plan: ReplyPlan;
}

export interface AgentTurnUsage {
  readonly requests: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  /** Parte de `inputTokens` que salió del cache de prompts. */
  readonly cachedInputTokens?: number;
  /** Parte de `outputTokens` que fue razonamiento. */
  readonly reasoningTokens?: number;
}

export interface SendReplyInput {
  readonly conversationId: string;
  readonly message: OutboundMessage;
  /** Si la respuesta es del agente: lo que recuerda después del turno. */
  readonly agentTurn?: {
    readonly memory: readonly unknown[];
    readonly searchCriteria?: unknown;
    readonly shownProperties?: unknown;
    readonly usage?: AgentTurnUsage | undefined;
    /** Versión de las instrucciones con que respondió, para comparar versiones del prompt. */
    readonly promptVersion?: string | undefined;
  };
  /** Cliente que se registró durante el turno. */
  readonly clientId?: string | undefined;
}

// Monitoreo del agente de IA (ADR 0058): gasto en OpenAI y topes alcanzados.

export const AI_LIMIT_VALUES = [
  'daily_budget',
  'failure_breaker',
  'contact_per_hour',
  'contact_per_day',
  'whatsapp_outbound_per_day',
  'web_chat_replies_per_day',
  'web_ip_per_10_min',
  'web_ip_per_day',
  'web_ip_new_sessions_per_day',
] as const;
export const AI_LIMIT_SOURCE_VALUES = ['agent', 'web'] as const;
export const AI_USAGE_KIND_VALUES = ['turn', 'failed_turn', 'transcription'] as const;

/** Un tope que frenó una respuesta. `limitValue` va como en el `.env` (dólares en el presupuesto). */
export const RecordAiLimitHitInputSchema = z.object({
  limit: z.enum(AI_LIMIT_VALUES),
  channel: z.enum(CONVERSATION_CHANNEL_VALUES).optional(),
  conversationId: z.uuid().optional(),
  /** IP del visitante del sitio: se guarda enmascarado. */
  visitorIp: z.string().max(100).optional(),
  limitValue: z.number().nonnegative().max(1_000_000_000),
});
export type RecordAiLimitHitInput = z.input<typeof RecordAiLimitHitInputSchema>;

/** Un gasto estimado en OpenAI: un turno del agente (también fallido) o una transcripción. */
export const RecordAiUsageInputSchema = z.object({
  channel: z.enum(CONVERSATION_CHANNEL_VALUES),
  kind: z.enum(AI_USAGE_KIND_VALUES),
  costUsd: z.number().nonnegative().max(1000),
  inputTokens: z.number().int().nonnegative().default(0),
  cachedInputTokens: z.number().int().nonnegative().default(0),
  outputTokens: z.number().int().nonnegative().default(0),
});
export type RecordAiUsageInput = z.input<typeof RecordAiUsageInputSchema>;

/** Los valores de los topes con que arrancó una app, como están en su `.env`. */
export const ReportAiLimitSettingsInputSchema = z.object({
  source: z.enum(AI_LIMIT_SOURCE_VALUES),
  values: z.partialRecord(z.enum(AI_LIMIT_VALUES), z.number().nonnegative().max(1_000_000_000)),
});
export type ReportAiLimitSettingsInput = z.input<typeof ReportAiLimitSettingsInputSchema>;

export const ListAiLimitHitsQuerySchema = pageQuerySchema({
  sortable: ['lastAt'],
  defaultSort: { field: 'lastAt', direction: 'desc' },
}).extend({
  limit: multiValueSchema(z.enum(AI_LIMIT_VALUES)),
});
export type ListAiLimitHitsQuery = z.input<typeof ListAiLimitHitsQuerySchema>;

export type AiLimitValue = (typeof AI_LIMIT_VALUES)[number];
export type AiLimitSourceValue = (typeof AI_LIMIT_SOURCE_VALUES)[number];

/** Una fila del listado: un tope alcanzado por un sujeto dentro de una hora. */
export interface AiLimitHitItem {
  readonly id: string;
  readonly limit: AiLimitValue;
  readonly channel: (typeof CONVERSATION_CHANNEL_VALUES)[number] | null;
  readonly conversationId: string | null;
  /** El contacto del módulo clients, si la conversación ya tiene uno. */
  readonly clientId: string | null;
  /** Teléfono enmascarado (WhatsApp) o `null`. */
  readonly contact: string | null;
  /** IP enmascarado del visitante del sitio o `null`. */
  readonly visitor: string | null;
  /** Valor del tope en ese momento: cantidad, o centavos de dólar en el presupuesto. */
  readonly limitValue: number;
  /** Veces que se chocó con el tope en esa hora. */
  readonly hits: number;
  readonly firstAt: string;
  readonly lastAt: string;
}

export interface AiLimitHitsPage {
  readonly items: readonly AiLimitHitItem[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}

/** Un tope con su valor vigente y cuántas veces se alcanzó. */
export interface AiLimitStatus {
  readonly limit: AiLimitValue;
  readonly source: AiLimitSourceValue;
  readonly variable: string;
  /** Valor con que arrancó la app (centavos en el presupuesto); `null` si todavía no lo informó. */
  readonly value: number | null;
  readonly hits24h: number;
  readonly hits7d: number;
  readonly lastHitAt: string | null;
}

export interface AiMonitoringSummary {
  /** Gasto estimado de las últimas 24 h, en millonésimas de dólar. */
  readonly spentMicroUsd: bigint;
  readonly turns: number;
  readonly failedTurns: number;
  readonly transcriptions: number;
  /** Mensajes enviados en 24 h por canal (los que cuentan para su tope diario). */
  readonly whatsappOutbound: number;
  readonly webChatReplies: number;
  readonly limits: readonly AiLimitStatus[];
  /** Cuándo informó cada app sus topes (al arrancar). */
  readonly reportedAt: Readonly<Record<AiLimitSourceValue, string | null>>;
}
