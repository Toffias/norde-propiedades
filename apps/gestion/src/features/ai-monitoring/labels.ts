import type {
  AiLimitHitItem,
  AiLimitSourceValue,
  AiLimitValue,
} from '@norde/core/conversations/contracts';

// Textos de "Logs de IA" (ADR 0058): qué frena cada tope, qué servicio lo aplica y cómo se lee su
// valor.

export const AI_LIMIT_LABELS: Readonly<
  Record<AiLimitValue, { readonly label: string; readonly description: string }>
> = {
  daily_budget: {
    label: 'Gasto diario en OpenAI',
    description: 'Con el tope alcanzado, el agente no responde en ningún canal.',
  },
  failure_breaker: {
    label: 'Fallas seguidas del agente',
    description: 'Tras esas fallas el agente se pausa 10 minutos (OpenAI caído, sin crédito).',
  },
  contact_per_hour: {
    label: 'Mensajes de un contacto por hora',
    description: 'El contacto recibe un aviso de esperar y no le responde el agente.',
  },
  contact_per_day: {
    label: 'Mensajes de un contacto por día',
    description: 'El contacto recibe un aviso de esperar y no le responde el agente.',
  },
  whatsapp_outbound_per_day: {
    label: 'Envíos de WhatsApp por día',
    description: 'Con el tope alcanzado, nadie recibe respuesta por WhatsApp.',
  },
  web_chat_replies_per_day: {
    label: 'Respuestas del chat del sitio por día',
    description: 'Con el tope alcanzado, el chat del sitio no responde.',
  },
  web_ip_per_10_min: {
    label: 'Mensajes del chat por IP cada 10 minutos',
    description: 'El visitante ve "Recibimos muchos mensajes seguidos".',
  },
  web_ip_per_day: {
    label: 'Mensajes del chat por IP por día',
    description: 'El visitante ve "Recibimos muchos mensajes seguidos".',
  },
  web_ip_new_sessions_per_day: {
    label: 'Conversaciones nuevas por IP por día',
    description: 'El visitante no puede empezar otra conversación hasta el día siguiente.',
  },
};

export const AI_LIMIT_SOURCE_LABELS: Readonly<Record<AiLimitSourceValue, string>> = {
  // El agente atiende WhatsApp y el chat del sitio; el sitio frena por IP antes de llegar a él.
  agent: 'Agente de IA',
  web: 'Sitio web',
};

const usd = new Intl.NumberFormat('es-AR', {
  style: 'currency',
  currency: 'USD',
  currencyDisplay: 'symbol',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const count = new Intl.NumberFormat('es-AR');

/** Centavos de dólar como "US$ 30,00". */
export function formatUsdCents(cents: number): string {
  return usd.format(cents / 100);
}

/** Millonésimas de dólar (gasto estimado) como "US$ 8,52". */
export function formatMicroUsd(micros: bigint): string {
  // Dos decimales alcanzan: es una estimación. La división entera deja centavos exactos.
  return formatUsdCents(Number(micros / 10_000n));
}

export function formatCountValue(value: number): string {
  return count.format(value);
}

/** El valor de un tope como está en el `.env`: dólares en el presupuesto, cantidad en el resto. */
export function formatLimitValue(limit: AiLimitValue, value: number | null): string {
  if (value === null) return 'Sin informar';
  return limit === 'daily_budget' ? formatUsdCents(value) : formatCountValue(value);
}

/** A quién frenó: el contacto (enmascarado), el IP del visitante o a todos. */
export function hitSubject(hit: AiLimitHitItem): string {
  if (hit.contact !== null) return `WhatsApp ${hit.contact}`;
  if (hit.visitor !== null) return `IP ${hit.visitor}`;
  if (hit.conversationId !== null) {
    return hit.channel === 'web_chat' ? 'Visitante del chat del sitio' : 'Contacto de WhatsApp';
  }
  return 'Todos';
}

export const AI_CHANNEL_LABELS = { whatsapp: 'WhatsApp', web_chat: 'Chat del sitio' } as const;
