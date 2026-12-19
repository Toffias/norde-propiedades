'use server';

import { randomUUID } from 'node:crypto';

import { cookies } from 'next/headers';

import { getEnv } from '../../config/env';
import { getLogger } from '../../config/logger';
import { getContainer, type WebChatReply } from '../../container';
import { checkIpGuard, clientRateKey } from '../client-ip';
import { IP_BLOCKED_MESSAGE } from '../ip-guard';

import {
  CHAT_LIMIT_MONITORING,
  chatLimitValue,
  createChatLimits,
  type ChatLimitHit,
  type ChatLimits,
  type ChatLimitsConfig,
} from './chat-limits';
import { resolveChatSession } from './chat-session';
import { ChatMessageInputSchema, type ChatActionResult, type ChatReply } from './chat-contract';
import { chatListingHref } from './listing-link';

/**
 * Sesión anónima del visitante: identifica su conversación con el agente (ADR 0037). Va firmada con
 * `PAYLOAD_SECRET` (ver `chat-session.ts`).
 */
const SESSION_COOKIE = 'norde_chat';
const SESSION_MAX_AGE_S = 30 * 24 * 3600;

/**
 * Topes por IP del chat (`CHAT_MESSAGES_PER_10_MIN`, `CHAT_MESSAGES_PER_DAY`,
 * `CHAT_NEW_SESSIONS_PER_DAY`). El agente suma sus propios límites por sesión. Se arman al primer
 * mensaje: el módulo también se carga en el build, sin entorno.
 */
let chatLimits: ChatLimits | undefined;
function limitsConfig(): ChatLimitsConfig {
  const env = getEnv();
  return {
    messagesPer10Min: env.CHAT_MESSAGES_PER_10_MIN,
    messagesPerDay: env.CHAT_MESSAGES_PER_DAY,
    newSessionsPerDay: env.CHAT_NEW_SESSIONS_PER_DAY,
  };
}
function limits(): ChatLimits {
  chatLimits ??= createChatLimits(limitsConfig(), () => Date.now());
  return chatLimits;
}

/**
 * "Logs de IA" del panel (ADR 0058): con qué valores corren los topes del chat. Se informa una vez
 * por proceso, con el primer mensaje.
 */
let limitsReported = false;
async function reportLimits(): Promise<void> {
  if (limitsReported) return;
  limitsReported = true;
  const config = limitsConfig();
  const logger = getLogger().child({ component: 'site-chat' });
  try {
    const result = await getContainer().chatMonitoring.reportLimits({
      [CHAT_LIMIT_MONITORING.messages_per_10_min]: config.messagesPer10Min,
      [CHAT_LIMIT_MONITORING.messages_per_day]: config.messagesPerDay,
      [CHAT_LIMIT_MONITORING.new_sessions_per_day]: config.newSessionsPerDay,
    });
    if (result.isErr()) logger.error({ error: result.error }, 'Could not report the chat limits');
  } catch (error) {
    // Se reintenta con el próximo mensaje; el chat sigue funcionando.
    limitsReported = false;
    logger.error({ err: error }, 'Could not report the chat limits');
  }
}

/**
 * Deja constancia de qué tope cortó: en el log sin el IP (dato personal) y en "Logs de IA" del
 * panel con el IP enmascarado. Si el registro falla, se loguea y el visitante igual recibe el aviso.
 */
async function recordLimitHit(limit: ChatLimitHit, ip: string): Promise<void> {
  const logger = getLogger().child({ component: 'site-chat' });
  logger.warn({ limit }, 'Chat message rate limited');
  try {
    const result = await getContainer().chatMonitoring.limitHit({
      limit: CHAT_LIMIT_MONITORING[limit],
      channel: 'web_chat',
      visitorIp: ip,
      limitValue: chatLimitValue(limit, limitsConfig()),
    });
    if (result.isErr()) logger.error({ error: result.error }, 'Could not record the chat limit');
  } catch (error) {
    logger.error({ err: error }, 'Could not record the chat limit');
  }
}

const UNAVAILABLE =
  'El asistente no está disponible en este momento. Probá de nuevo en unos minutos.';
const BUSY_RESULT: ChatActionResult = {
  status: 'error',
  message:
    'Recibimos muchos mensajes seguidos. Esperá unos minutos y volvé a escribir, o seguí la consulta por WhatsApp.',
  busy: true,
};

/**
 * La sesión del visitante, de su cookie firmada; si no tiene (o no es válida), se crea una nueva.
 * `undefined` si ese IP ya abrió demasiadas hoy.
 */
async function sessionId(ip: string): Promise<string | undefined> {
  const store = await cookies();
  const env = getEnv();
  const session = resolveChatSession({
    cookie: store.get(SESSION_COOKIE)?.value,
    secret: env.PAYLOAD_SECRET,
    allowNew: () => limits().allowNewSession(ip),
    newId: randomUUID,
  });
  switch (session.kind) {
    case 'existing':
      return session.sessionId;
    case 'limited':
      return undefined;
    case 'created':
      store.set(SESSION_COOKIE, session.cookie, {
        httpOnly: true,
        sameSite: 'lax',
        secure: env.NODE_ENV === 'production',
        path: '/',
        maxAge: SESSION_MAX_AGE_S,
      });
      return session.sessionId;
  }
}

function toChatReply({ listing, ...reply }: WebChatReply): ChatReply {
  return {
    ...reply,
    listingUrl: listing ? chatListingHref(listing) : null,
    listingOmits: listing?.catalogOmits ?? [],
  };
}

/** Server Action del widget: manda el mensaje al agente y devuelve su respuesta. */
export async function sendChatMessage(input: unknown): Promise<ChatActionResult> {
  const parsed = ChatMessageInputSchema.safeParse(input);
  if (!parsed.success) return { status: 'error', message: 'No pudimos leer tu mensaje.' };

  const chat = getContainer().chat;
  if (!chat) return { status: 'error', message: UNAVAILABLE };
  // El chat tiene sus propios topes; un IP bloqueado por pasar otro (ADR 0063) tampoco chatea.
  if (!(await checkIpGuard()).allowed) {
    return { status: 'error', message: IP_BLOCKED_MESSAGE, busy: true };
  }
  const ip = await clientRateKey();
  const hit = limits().checkMessage(ip);
  if (hit) {
    await recordLimitHit(hit, ip);
    return BUSY_RESULT;
  }
  const session = await sessionId(ip);
  if (!session) {
    await recordLimitHit('new_sessions_per_day', ip);
    return BUSY_RESULT;
  }

  await reportLimits();
  const logger = getLogger().child({ component: 'site-chat' });
  try {
    const outcome = await chat.send({ sessionId: session, ...parsed.data });
    switch (outcome.kind) {
      case 'reply':
        return { status: 'ok', reply: outcome.reply && toChatReply(outcome.reply) };
      case 'busy':
        logger.warn('Chat message stopped by the agent session limits');
        return BUSY_RESULT;
      case 'unavailable':
        return { status: 'error', message: UNAVAILABLE };
    }
  } catch (error) {
    logger.error({ err: error }, 'Chat message could not be sent');
    return { status: 'error', message: UNAVAILABLE };
  }
}

/** "Nueva conversación": olvida la sesión, así el próximo mensaje arranca otra. */
export async function resetChatSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}
