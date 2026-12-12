// Composition root: único archivo de la app que importa @norde/infra.
// Instancia los adaptadores y arma los casos de uso de @norde/core que expone la app. Los procesos
// en segundo plano (relay del outbox y jobs) corren en apps/gestion (ADR 0021).

import { errorSummary } from '@norde/agent-kit';
import {
  RegisterContact,
  type InquiryPropertyLookup,
  type SavedSearchLocations,
} from '@norde/core/clients';
import {
  RecordAiLimitHit,
  RecordAiUsage,
  ReceiveInboundMessages,
  ReportAiLimitSettings,
  SendReply,
  TranscribeAudioMessage,
  type ChannelMessenger,
  type ChannelMessengers,
  type ConversationPolicy,
} from '@norde/core/conversations';
import { FindPropertyByPortalAd } from '@norde/core/portals';
import {
  GetOfferAvailability,
  GetPropertyDetail,
  GetPropertySummaries,
  SearchLocations,
  SearchProperties,
} from '@norde/core/properties';
import { RecordErrorLog } from '@norde/core/reporting';
import { Actor } from '@norde/core/shared';
import {
  createClientsUnitOfWork,
  createConversationsUnitOfWork,
  createDatabase,
  createPinoErrorLogSink,
  DrizzleDirectory,
  DrizzleErrorLogRepository,
  DrizzlePanelPropertyListQuery,
  DrizzlePortalAdLookup,
  DrizzlePropertyCatalogQuery,
  DrizzlePropertySearchQuery,
  DrizzleUserAccessQuery,
  MetaWhatsAppMessenger,
  openAIModeration,
  SystemClock,
  UuidV7IdGenerator,
  WebChatMessenger,
  WhatsAppAudioTranscriber,
  type Database,
  type PinoErrorLogSink,
} from '@norde/infra';
import type { Logger } from 'pino';

import { createCustomerAssistant } from './assistant/customer-assistant';
import { createAiMonitor } from './channels/shared/ai-monitor';
import { DailyBudget } from './channels/shared/daily-budget';
import { FailureBreaker } from './channels/shared/failure-breaker';
import type { WhatsAppInbound } from './channels/whatsapp/inbound';
import { KeyedQueue } from './channels/shared/keyed-queue';
import type { WebChatRouteOptions } from './channels/web-chat/web-chat-routes';
import { WebChatTurnHandler } from './channels/web-chat/web-chat-turn-handler';
import { MessageBatcher } from './channels/whatsapp/message-batcher';
import { NoticeThrottle } from './channels/whatsapp/notices';
import type { WhatsAppWebhookOptions } from './channels/whatsapp/webhook-routes';
import { WhatsAppTurnHandler } from './channels/whatsapp/whatsapp-turn-handler';
import { whatsAppConfig, type Env } from './config/env';
import type { HealthCheck } from './http/routes/health';

const HOUR_MS = 3_600_000;

/** El único actor de este proceso: el agente de IA, con lo justo para conversar. */
const AGENT_ACTOR = Actor.system('agent-ia', [
  'properties:read',
  'clients:create',
  // Lo que registra queda también en la bandeja de consultas (#45).
  'inquiries:receive',
  'conversations:receive',
  'conversations:reply',
  // Consumo y topes para "Logs de IA" del panel (ADR 0058).
  'ai-monitoring:record',
]);

export interface ContainerOverrides {
  /** Reemplaza el envío por WhatsApp (el simulador imprime en consola). */
  readonly whatsappMessenger?: ChannelMessenger;
}

export interface Container {
  readonly healthCheck: HealthCheck;
  /** `undefined` si el canal WhatsApp no está configurado. */
  readonly whatsapp:
    | {
        readonly webhook: WhatsAppWebhookOptions | undefined;
        readonly handler: WhatsAppTurnHandler;
      }
    | undefined;
  /** `undefined` si el chat del sitio no está configurado (`WEB_CHAT_SECRET`). */
  readonly webChat: WebChatRouteOptions | undefined;
  /** Informa al panel con qué valores de sus topes arrancó el agente (ADR 0058). */
  reportLimits(): Promise<void>;
  /** Guarda los `error` y `fatal` del logger en el log de errores (ADR 0061). */
  readonly errorLogSink: PinoErrorLogSink;
  close(): Promise<void>;
}

/** Quien guarda los errores que loguea el agente (ADR 0061). */
const ERROR_LOG_ACTOR = Actor.system('agent-ia', ['system-health:record']);

export function createContainer(
  env: Env,
  logger: Logger,
  overrides: ContainerOverrides = {},
): Container {
  const database = createDatabase({ url: env.DATABASE_URL, applicationName: 'norde-agent' });
  const { db } = database;
  const clock = new SystemClock();
  const ids = new UuidV7IdGenerator();

  // Casos de uso
  const properties = new DrizzlePropertySearchQuery(db);
  const searchProperties = new SearchProperties({ properties });
  const searchListedProperties = new SearchProperties({ properties, audience: 'web' });
  const getPropertyDetail = new GetPropertyDetail({ properties });
  const getOfferAvailability = new GetOfferAvailability({ properties });
  const findPropertyByPortalAd = new FindPropertyByPortalAd({ ads: new DrizzlePortalAdLookup(db) });
  const searchLocations = new SearchLocations({ catalog: new DrizzlePropertyCatalogQuery(db) });
  const registerContact = new RegisterContact({
    uow: createClientsUnitOfWork(db, { ids, clock }),
    properties: inquiryPropertyLookup(db),
    locations: catalogLocations(searchLocations),
    ids,
    clock,
  });

  // Canal WhatsApp
  const credentials = whatsAppConfig(env);
  const whatsappMessenger =
    overrides.whatsappMessenger ??
    (credentials &&
      new MetaWhatsAppMessenger({
        accessToken: credentials.accessToken,
        phoneNumberId: credentials.phoneNumberId,
        apiVersion: env.WHATSAPP_API_VERSION,
        baseUrl: env.WHATSAPP_API_BASE_URL,
        stripArgentineNine: env.WHATSAPP_STRIP_AR_NINE,
        logger,
      }));
  const webChatEnabled = env.WEB_CHAT_SECRET !== undefined && env.OPENAI_API_KEY !== undefined;
  const messengers: ChannelMessengers = {
    ...(whatsappMessenger && { whatsapp: whatsappMessenger }),
    ...(webChatEnabled && { web_chat: new WebChatMessenger() }),
  };

  const policy: ConversationPolicy = {
    idleResetAfterMs: env.CONVERSATION_IDLE_RESET_HOURS * HOUR_MS,
    maxInboundAgeMs: env.MAX_INBOUND_AGE_HOURS * HOUR_MS,
    maxInboundTextChars: env.MAX_INBOUND_TEXT_CHARS,
    usageLimits: {
      whatsapp: {
        perContactPerHour: env.LIMIT_CONTACT_MESSAGES_PER_HOUR,
        perContactPerDay: env.LIMIT_CONTACT_MESSAGES_PER_DAY,
        outboundPerDay: env.LIMIT_WHATSAPP_OUTBOUND_PER_DAY,
      },
      web_chat: {
        perContactPerHour: env.LIMIT_CONTACT_MESSAGES_PER_HOUR,
        perContactPerDay: env.LIMIT_CONTACT_MESSAGES_PER_DAY,
        outboundPerDay: env.LIMIT_WEB_CHAT_REPLIES_PER_DAY,
      },
    },
  };
  const conversationsUow = createConversationsUnitOfWork(db, { ids, clock });
  const receiveInbound = new ReceiveInboundMessages({
    uow: conversationsUow,
    ids,
    clock,
    messengers,
    policy,
  });
  const sendReply = new SendReply({ uow: conversationsUow, ids, clock, messengers });
  const monitor = createAiMonitor({
    recordLimitHit: new RecordAiLimitHit({ uow: conversationsUow, ids, clock }),
    recordUsage: new RecordAiUsage({ uow: conversationsUow, ids, clock }),
    actor: AGENT_ACTOR,
    limits: {
      daily_budget: env.AGENT_DAILY_BUDGET_USD,
      failure_breaker: env.AGENT_BREAKER_THRESHOLD,
    },
    logger,
  });
  const reportLimitSettings = new ReportAiLimitSettings({ uow: conversationsUow, clock });

  // El mismo agente para todos los canales.
  const assistant =
    env.OPENAI_API_KEY === undefined
      ? undefined
      : createCustomerAssistant({
          model: { name: env.OPENAI_MODEL, apiKey: env.OPENAI_API_KEY },
          maxMemoryItems: env.AGENT_MAX_MEMORY_ITEMS,
          onToolError: (tool, error) => {
            // Solo nombre y mensaje: un error de Drizzle trae los parámetros (teléfono, email).
            logger.error({ error: errorSummary(error), tool }, 'Agent tool failed');
          },
          moderation: env.AGENT_MODERATION
            ? openAIModeration({
                apiKey: env.OPENAI_API_KEY,
                onError: (error) => {
                  logger.error({ err: error }, 'OpenAI moderation failed: message let through');
                },
                onBlocked: (categories) => {
                  logger.warn({ categories }, 'Customer message blocked by moderation');
                },
              })
            : undefined,
          onUnverifiedAmounts: (amounts) => {
            logger.warn({ amounts }, 'Agent reply mentions amounts not seen in tools or messages');
          },
          actor: AGENT_ACTOR,
          siteUrl: env.PUBLIC_SITE_URL,
          searchProperties,
          searchListedProperties,
          getPropertyDetail,
          getOfferAvailability,
          contact: {
            contactPageUrl: new URL('/contacto', env.PUBLIC_SITE_URL).toString(),
            whatsapp: env.AGENT_CONTACT_WHATSAPP,
            phone: env.AGENT_CONTACT_PHONE,
            email: env.AGENT_CONTACT_EMAIL,
          },
          findPropertyByPortalAd,
          registerContact,
          searchLocations,
        });
  const budget = new DailyBudget(env.AGENT_DAILY_BUDGET_USD, {
    inputPerMillion: env.OPENAI_PRICE_INPUT_PER_MTOK,
    cachedInputPerMillion: env.OPENAI_PRICE_CACHED_INPUT_PER_MTOK,
    outputPerMillion: env.OPENAI_PRICE_OUTPUT_PER_MTOK,
  });
  // Un breaker por canal: si el abuso del chat del sitio hace fallar al agente, WhatsApp sigue.
  const newBreaker = () =>
    new FailureBreaker(env.AGENT_BREAKER_THRESHOLD, env.AGENT_BREAKER_COOLDOWN_MINUTES * 60_000);

  // WhatsApp y el chat del sitio comparten la cola: las claves (número, sesión) no se pisan.
  const queue = new KeyedQueue();
  let batcher: MessageBatcher<WhatsAppInbound> | undefined;
  let whatsapp: Container['whatsapp'];

  if (whatsappMessenger && assistant) {
    const transcribeAudio =
      credentials && env.OPENAI_API_KEY
        ? new TranscribeAudioMessage({
            transcriber: new WhatsAppAudioTranscriber({
              accessToken: credentials.accessToken,
              apiVersion: env.WHATSAPP_API_VERSION,
              baseUrl: env.WHATSAPP_API_BASE_URL,
              openai: { apiKey: env.OPENAI_API_KEY, model: env.OPENAI_TRANSCRIBE_MODEL },
            }),
          })
        : undefined;
    const handler = new WhatsAppTurnHandler({
      receiveInbound,
      sendReply,
      transcribeAudio,
      audioCostUsd: env.OPENAI_PRICE_PER_AUDIO_USD,
      assistant,
      actor: AGENT_ACTOR,
      breaker: newBreaker(),
      memoryResetAfterHours: env.CONVERSATION_IDLE_RESET_HOURS,
      budget,
      monitor,
      siteUrl: env.PUBLIC_SITE_URL,
      notices: new NoticeThrottle(HOUR_MS),
      singleMessageTips: new NoticeThrottle(env.CONVERSATION_IDLE_RESET_HOURS * HOUR_MS),
      now: () => clock.now(),
      logger,
    });
    const activeBatcher = new MessageBatcher<WhatsAppInbound>({
      queue,
      keyOf: (message) => message.from,
      debounceMs: env.WHATSAPP_DEBOUNCE_MS,
      process: (messages) => handler.handle(messages),
      onError: (error, messages) => {
        logger.error(
          { error: errorSummary(error), count: messages.length },
          'WhatsApp batch failed',
        );
      },
    });
    batcher = activeBatcher;
    whatsapp = {
      handler,
      webhook: credentials && {
        verifyToken: credentials.verifyToken,
        appSecret: credentials.appSecret,
        phoneNumberId: credentials.phoneNumberId,
        onMessage: (message) => {
          activeBatcher.push(message);
        },
      },
    };
  } else {
    logger.warn('WhatsApp channel disabled: set the WHATSAPP_* variables and OPENAI_API_KEY');
  }

  let webChat: Container['webChat'];
  if (webChatEnabled && assistant && env.WEB_CHAT_SECRET) {
    const handler = new WebChatTurnHandler({
      receiveInbound,
      sendReply,
      assistant,
      actor: AGENT_ACTOR,
      breaker: newBreaker(),
      memoryResetAfterHours: env.CONVERSATION_IDLE_RESET_HOURS,
      budget,
      monitor,
      siteUrl: env.PUBLIC_SITE_URL,
      now: () => clock.now(),
      logger,
    });
    webChat = {
      secret: env.WEB_CHAT_SECRET,
      handle: (message) =>
        queue.enqueue(`web_chat:${message.sessionId}`, () => handler.handle(message)),
    };
  } else {
    logger.warn('Web chat disabled: set WEB_CHAT_SECRET and OPENAI_API_KEY');
  }

  return {
    healthCheck: async () => {
      try {
        await database.ping();
        return { database: 'up' };
      } catch (error) {
        logger.warn({ err: error }, 'database health check failed');
        return { database: 'down' };
      }
    },
    whatsapp,
    webChat,
    reportLimits: async () => {
      const result = await reportLimitSettings.execute(
        {
          source: 'agent',
          values: {
            daily_budget: env.AGENT_DAILY_BUDGET_USD,
            failure_breaker: env.AGENT_BREAKER_THRESHOLD,
            contact_per_hour: env.LIMIT_CONTACT_MESSAGES_PER_HOUR,
            contact_per_day: env.LIMIT_CONTACT_MESSAGES_PER_DAY,
            whatsapp_outbound_per_day: env.LIMIT_WHATSAPP_OUTBOUND_PER_DAY,
            web_chat_replies_per_day: env.LIMIT_WEB_CHAT_REPLIES_PER_DAY,
          },
        },
        AGENT_ACTOR,
      );
      if (result.isErr()) {
        logger.error({ error: result.error }, 'Could not report the agent limits');
      }
    },
    errorLogSink: createErrorLogSink(db, ids, clock, logger),
    close: async () => {
      // Primero se termina lo que está en curso; después se liberan las conexiones.
      await batcher?.drain();
      await queue.idle();
      await database.close();
    },
  };
}

/**
 * Lo que la consulta de la bandeja toma de la propiedad (sucursal del captador, tipo, operaciones,
 * barrio), por la API pública de properties. Igual que la entrada de consultas de `apps/gestion`.
 */
function inquiryPropertyLookup(db: Database): InquiryPropertyLookup {
  const directory = new DrizzleDirectory(db);
  const userAccess = new DrizzleUserAccessQuery(db);
  const summaries = new GetPropertySummaries({
    properties: new DrizzlePanelPropertyListQuery(db),
    users: { names: (userIds) => directory.names('user', userIds) },
  });
  return {
    async facts(propertyId) {
      const rows = await summaries.execute({ ids: [propertyId] }, AGENT_ACTOR);
      const row = rows.isOk() ? rows.value[0] : undefined;
      if (!row) return undefined;
      const producer = row.producer && (await userAccess.findByUserId(row.producer.id));
      return {
        branchId: producer?.branchId,
        propertyType: row.propertyType,
        operations: row.operations.map((o) => o.operation),
        neighborhood: row.neighborhood,
        developmentId: row.developmentId,
      };
    },
  };
}

/** Las ubicaciones de la búsqueda que trae el agente que existen en el catálogo de properties. */
function catalogLocations(searchLocations: SearchLocations): SavedSearchLocations {
  return {
    async labels(ids, actor) {
      const page = await searchLocations.execute(
        { ids: [...ids], pageSize: Math.max(ids.length, 1) },
        actor,
      );
      if (page.isErr()) return new Map();
      return new Map(
        page.value.items.map((location) => [
          location.id,
          { id: location.id, name: location.name, hint: location.place || undefined },
        ]),
      );
    },
  };
}

/** Si guardar un error falla, se avisa con `warn`, que no vuelve a entrar al log de errores. */
function createErrorLogSink(
  db: Database,
  ids: UuidV7IdGenerator,
  clock: SystemClock,
  logger: Logger,
): PinoErrorLogSink {
  const record = new RecordErrorLog({ errors: new DrizzleErrorLogRepository(db), ids, clock });
  return createPinoErrorLogSink({
    app: 'agent',
    record: (input) => record.execute(input, ERROR_LOG_ACTOR),
    onFailure: (failure) => {
      logger.warn({ err: failure }, 'Could not store an error in the error log');
    },
    onThrottled: (dropped) => {
      logger.warn({ dropped }, 'Error log throttled: errors not stored');
    },
  });
}
