// Monitoreo del agente de IA (ADR 0058): cuánto gasta y cuándo lo frena un tope. Cada tope se
// configura con una variable de entorno de apps/agent o de apps/web; la pantalla "Logs de IA" del
// panel muestra cuál se alcanzó, para saber qué variable subir.

import type { ConversationChannel } from './conversation';

/** Los topes que pueden dejar a alguien sin respuesta del agente. */
export const AI_LIMITS = [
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

export type AiLimit = (typeof AI_LIMITS)[number];

/** La app que aplica el tope y en cuyo `.env` está su variable. */
export const AI_LIMIT_SOURCES = ['agent', 'web'] as const;
export type AiLimitSource = (typeof AI_LIMIT_SOURCES)[number];

export interface AiLimitDefinition {
  readonly source: AiLimitSource;
  /** La variable de entorno que lo configura. */
  readonly variable: string;
  /**
   * A quién frena: a todos (`global`), a un contacto de una conversación (`contact`) o a un IP
   * del sitio (`visitor`).
   */
  readonly scope: 'global' | 'contact' | 'visitor';
  /** `usd_cents`: el valor del tope es un monto en centavos de dólar; `count`: una cantidad. */
  readonly unit: 'count' | 'usd_cents';
}

export const AI_LIMIT_DEFINITIONS: Readonly<Record<AiLimit, AiLimitDefinition>> = {
  daily_budget: {
    source: 'agent',
    variable: 'AGENT_DAILY_BUDGET_USD',
    scope: 'global',
    unit: 'usd_cents',
  },
  failure_breaker: {
    source: 'agent',
    variable: 'AGENT_BREAKER_THRESHOLD',
    scope: 'global',
    unit: 'count',
  },
  contact_per_hour: {
    source: 'agent',
    variable: 'LIMIT_CONTACT_MESSAGES_PER_HOUR',
    scope: 'contact',
    unit: 'count',
  },
  contact_per_day: {
    source: 'agent',
    variable: 'LIMIT_CONTACT_MESSAGES_PER_DAY',
    scope: 'contact',
    unit: 'count',
  },
  whatsapp_outbound_per_day: {
    source: 'agent',
    variable: 'LIMIT_WHATSAPP_OUTBOUND_PER_DAY',
    scope: 'global',
    unit: 'count',
  },
  web_chat_replies_per_day: {
    source: 'agent',
    variable: 'LIMIT_WEB_CHAT_REPLIES_PER_DAY',
    scope: 'global',
    unit: 'count',
  },
  web_ip_per_10_min: {
    source: 'web',
    variable: 'CHAT_MESSAGES_PER_10_MIN',
    scope: 'visitor',
    unit: 'count',
  },
  web_ip_per_day: {
    source: 'web',
    variable: 'CHAT_MESSAGES_PER_DAY',
    scope: 'visitor',
    unit: 'count',
  },
  web_ip_new_sessions_per_day: {
    source: 'web',
    variable: 'CHAT_NEW_SESSIONS_PER_DAY',
    scope: 'visitor',
    unit: 'count',
  },
};

/** Los topes que configura cada app: los que informa al arrancar. */
export function limitsOf(source: AiLimitSource): readonly AiLimit[] {
  return AI_LIMITS.filter((limit) => AI_LIMIT_DEFINITIONS[limit].source === source);
}

/** Qué tope de conversación frenó la respuesta, según el motivo de `evaluateUsage`. */
export function usageLimitHit(
  reason: 'contact_hour' | 'contact_day' | 'channel_day',
  channel: ConversationChannel,
): AiLimit {
  switch (reason) {
    case 'contact_hour':
      return 'contact_per_hour';
    case 'contact_day':
      return 'contact_per_day';
    case 'channel_day':
      return channel === 'whatsapp' ? 'whatsapp_outbound_per_day' : 'web_chat_replies_per_day';
  }
}

const HOUR_MS = 3_600_000;

/**
 * Los choques con un mismo tope y del mismo sujeto se agrupan por hora: una fila por hora con
 * cuántas veces pasó. Así un contacto insistente o un ataque no llenan la tabla.
 */
export function limitHitBucket(at: Date): Date {
  return new Date(Math.floor(at.getTime() / HOUR_MS) * HOUR_MS);
}

/** Clave del sujeto para agrupar: la conversación, el IP enmascarado o nadie (tope global). */
export function limitHitSubject(subject: {
  readonly conversationId: string | null;
  readonly visitor: string | null;
}): string {
  return subject.conversationId ?? subject.visitor ?? '';
}

/**
 * IP del visitante sin su última parte (dato personal): `190.12.34.x` o los primeros tres
 * grupos de una IPv6. Alcanza para ver si muchos cortes vienen de un mismo lugar o si el proxy no
 * pasa el IP real (todos con el mismo).
 */
export function maskIp(ip: string): string {
  const trimmed = ip.trim();
  if (trimmed === '') return 'desconocido';
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/.exec(trimmed.replace(/^::ffff:/i, ''));
  if (v4) return `${v4[1]}.${v4[2]}.${v4[3]}.x`;
  if (trimmed.includes(':')) {
    const groups = trimmed.split(':').filter((group) => group !== '');
    return `${groups.slice(0, 3).join(':')}:…`;
  }
  return 'desconocido';
}

/** Teléfono del contacto con solo sus últimos 4 dígitos visibles. */
export function maskExternalId(externalId: string): string {
  const digits = externalId.replace(/\D/g, '');
  return digits.length <= 4 ? '••••' : `••••${digits.slice(-4)}`;
}

/** Tipos de gasto en OpenAI que se registran. */
export const AI_USAGE_KINDS = ['turn', 'failed_turn', 'transcription'] as const;
export type AiUsageKind = (typeof AI_USAGE_KINDS)[number];

/**
 * El costo estimado en millonésimas de dólar (un turno cuesta fracciones de centavo). Es una
 * estimación con los precios del `.env`, no un monto facturado.
 */
export function usdToMicros(usd: number): bigint {
  if (!Number.isFinite(usd) || usd <= 0) return 0n;
  return BigInt(Math.round(usd * 1_000_000));
}

/** El valor de un tope tal como se guarda: cantidad, o centavos si es un monto en dólares. */
export function limitValueOf(limit: AiLimit, value: number): number {
  return AI_LIMIT_DEFINITIONS[limit].unit === 'usd_cents' ? Math.round(value * 100) : value;
}
