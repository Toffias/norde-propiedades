import { createRateLimiter } from '../rate-limit';

const DAY_MS = 24 * 3_600_000;

/** Qué tope frenó un mensaje, para el log: cada uno tiene su propia variable. */
export type ChatLimitHit = 'messages_per_10_min' | 'messages_per_day' | 'new_sessions_per_day';

/** El tope de "Logs de IA" del panel (ADR 0058) que corresponde a cada corte del chat. */
export const CHAT_LIMIT_MONITORING = {
  messages_per_10_min: 'web_ip_per_10_min',
  messages_per_day: 'web_ip_per_day',
  new_sessions_per_day: 'web_ip_new_sessions_per_day',
} as const satisfies Record<ChatLimitHit, string>;

/** El valor configurado de cada tope, para registrarlo junto con el corte. */
export function chatLimitValue(hit: ChatLimitHit, config: ChatLimitsConfig): number {
  switch (hit) {
    case 'messages_per_10_min':
      return config.messagesPer10Min;
    case 'messages_per_day':
      return config.messagesPerDay;
    case 'new_sessions_per_day':
      return config.newSessionsPerDay;
  }
}

export interface ChatLimitsConfig {
  /** `CHAT_MESSAGES_PER_10_MIN`. */
  readonly messagesPer10Min: number;
  /** `CHAT_MESSAGES_PER_DAY`: cada mensaje es un turno del LLM. */
  readonly messagesPerDay: number;
  /**
   * `CHAT_NEW_SESSIONS_PER_DAY`. "Nueva conversación" crea otra sesión con contadores en cero en el
   * agente: sin este tope, se esquivarían sus límites por sesión.
   */
  readonly newSessionsPerDay: number;
}

export interface ChatLimits {
  /** Cuenta un mensaje del IP; devuelve el tope que pasó, o `undefined` si puede seguir. */
  readonly checkMessage: (ip: string) => ChatLimitHit | undefined;
  /** Cuenta una conversación nueva del IP; `false` si ya abrió demasiadas hoy. */
  readonly allowNewSession: (ip: string) => boolean;
}

/**
 * Los topes por IP del chat del sitio, en memoria (la web corre en una sola instancia). Las ventanas
 * diarias son de 24 horas desde el primer mensaje, no por día calendario.
 */
export function createChatLimits(config: ChatLimitsConfig, now: () => number): ChatLimits {
  const shortTerm = createRateLimiter(config.messagesPer10Min, now);
  const daily = createRateLimiter(config.messagesPerDay, now, DAY_MS);
  const newSessions = createRateLimiter(config.newSessionsPerDay, now, DAY_MS);
  return {
    checkMessage: (ip) => {
      if (!shortTerm(ip)) return 'messages_per_10_min';
      if (!daily(ip)) return 'messages_per_day';
      return undefined;
    },
    allowNewSession: (ip) => newSessions(ip),
  };
}
