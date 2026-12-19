import 'server-only';

// Composition root: único archivo de la app que importa @norde/infra.
// Arma los casos de uso de @norde/core (propiedades, emprendimientos, contactos, envíos) que usa
// el sitio.
// El contenido editorial NO pasa por acá: se lee con la Local API de Payload.

import {
  ConfirmSearchSubscription,
  GetSearchSubscription,
  GetSharedListing,
  OpenSharedListing,
  ReactToSharedListing,
  UnsubscribeFromFollowUps,
} from '@norde/core/clients';
import {
  RecordAiLimitHit,
  ReportAiLimitSettings,
  type RecordAiLimitHitInput,
  type ReportAiLimitSettingsInput,
} from '@norde/core/conversations';
import {
  GetPropertyDetail,
  GetPublicPhoto,
  GetPublicPropertyMap,
  GetPublicSearchFacets,
  GetFeaturedDevelopment,
  GetPublishedDevelopment,
  SearchProperties,
  SearchPublicLocations,
  SearchPublishedDevelopments,
  ListPublishedDevelopmentLocations,
} from '@norde/core/properties';
import { RecordErrorLog } from '@norde/core/reporting';
import { GetCompanyLogo } from '@norde/core/settings';
import { Actor } from '@norde/core/shared';
import {
  createClientsUnitOfWork,
  createConversationsUnitOfWork,
  createDatabase,
  createPinoErrorLogSink,
  DrizzleCompanySettingsRepository,
  DrizzleErrorLogRepository,
  DrizzleDefaultAssignee,
  DrizzleDirectory,
  DrizzlePropertySearchQuery,
  DrizzlePublicLocationQuery,
  DrizzlePublishedDevelopmentQuery,
  LocalFileStorage,
  RandomSharedListingTokens,
  S3FileStorage,
  SystemClock,
  UuidV7IdGenerator,
  WebChatClient,
  WebInquiryClient,
  WebSearchSubscriptionClient,
  type WebChatMessage,
  type WebChatOutcome,
  type DatabaseConnection,
  type WebInquiry,
  type WebInquiryOutcome,
  type WebSearchSubscription,
  type WebSearchSubscriptionOutcome,
  IpGuard,
  clientIpFromHeaders,
} from '@norde/infra';

import { getEnv, type Env } from './config/env';
import { getLogger, setErrorLogSink } from './config/logger';
import type { RequestIpGuard } from './lib/ip-guard';

/**
 * El sitio público lee como `system:web`: solo lo publicado, con las reglas del dominio
 * (ADR 0023). Los formularios suman sus permisos cuando lleguen (contacto, tasación).
 */
const WEB_ACTOR = Actor.system('web', ['properties:read']);

/** Quien guarda los errores que loguea el sitio en el log de errores del panel (ADR 0061). */
const ERROR_LOG_ACTOR = Actor.system('web', ['system-health:record']);

/** La página `/suscripcion/<token>`: confirma la suscripción a una búsqueda (#208). */
const SUBSCRIPTION_ACTOR = Actor.system('web', ['clients:subscribe-searches']);

/** La página `/e/<token>` de un envío: la lee y registra lo que hace el cliente (#104). */
const SHARED_LISTING_ACTOR = Actor.system('web', ['clients:respond-to-listings']);

/** El chat del sitio registra sus topes por IP para "Logs de IA" del panel (ADR 0058). */
const CHAT_MONITORING_ACTOR = Actor.system('web', ['ai-monitoring:record']);

/** Lo que el chat del sitio registra para "Logs de IA" del panel. */
export interface ChatMonitoringUseCases {
  limitHit(input: RecordAiLimitHitInput): ReturnType<RecordAiLimitHit['execute']>;
  reportLimits(
    values: ReportAiLimitSettingsInput['values'],
  ): ReturnType<ReportAiLimitSettings['execute']>;
}

/** Casos de uso de propiedades, ya con el actor de la web. */
export interface PropertiesUseCases {
  search(
    input: Parameters<SearchProperties['execute']>[0],
  ): ReturnType<SearchProperties['execute']>;
  detail(
    input: Parameters<GetPropertyDetail['execute']>[0],
  ): ReturnType<GetPropertyDetail['execute']>;
  photo(input: Parameters<GetPublicPhoto['execute']>[0]): ReturnType<GetPublicPhoto['execute']>;
  map(
    input: Parameters<GetPublicPropertyMap['execute']>[0],
  ): ReturnType<GetPublicPropertyMap['execute']>;
  /** Cuántas propiedades daría cada opción del buscador ("2 ambientes (14)"). */
  facets(
    input: Parameters<GetPublicSearchFacets['execute']>[0],
  ): ReturnType<GetPublicSearchFacets['execute']>;
  /** Barrios y localidades con propiedades publicadas (autocompletado del buscador). */
  locations(
    input: Parameters<SearchPublicLocations['execute']>[0],
  ): ReturnType<SearchPublicLocations['execute']>;
}

/** Emprendimientos que se comercializan, ya con el actor de la web. */
export interface DevelopmentsUseCases {
  search(
    input: Parameters<SearchPublishedDevelopments['execute']>[0],
  ): ReturnType<SearchPublishedDevelopments['execute']>;
  detail(
    input: Parameters<GetPublishedDevelopment['execute']>[0],
  ): ReturnType<GetPublishedDevelopment['execute']>;
  locations(
    input: Parameters<ListPublishedDevelopmentLocations['execute']>[0],
  ): ReturnType<ListPublishedDevelopmentLocations['execute']>;
  /** El destacado de la ventana de bienvenida. */
  featured(): ReturnType<GetFeaturedDevelopment['execute']>;
}

/** La página de un envío de propiedades, ya con el actor de la web. */
export interface SharedListingsUseCases {
  get(input: Parameters<GetSharedListing['execute']>[0]): ReturnType<GetSharedListing['execute']>;
  open(
    input: Parameters<OpenSharedListing['execute']>[0],
  ): ReturnType<OpenSharedListing['execute']>;
  react(
    input: Parameters<ReactToSharedListing['execute']>[0],
  ): ReturnType<ReactToSharedListing['execute']>;
  /** La baja de los seguimientos automáticos, desde el link del email. */
  unsubscribe(
    input: Parameters<UnsubscribeFromFollowUps['execute']>[0],
  ): ReturnType<UnsubscribeFromFollowUps['execute']>;
}

/** La confirmación de una suscripción a una búsqueda (#208), ya con el actor de la web. */
export interface SearchSubscriptionsUseCases {
  get(
    input: Parameters<GetSearchSubscription['execute']>[0],
  ): ReturnType<GetSearchSubscription['execute']>;
  confirm(
    input: Parameters<ConfirmSearchSubscription['execute']>[0],
  ): ReturnType<ConfirmSearchSubscription['execute']>;
}

/**
 * Los pedidos de suscripción, que se mandan a apps/gestion (manda el email de confirmación).
 * `undefined` si no está configurado.
 */
export interface SubscriptionSender {
  send(subscription: WebSearchSubscription): Promise<WebSearchSubscriptionOutcome>;
}

/** Las consultas del formulario, que se mandan a apps/gestion. `undefined` si no está configurado. */
export interface InquirySender {
  send(inquiry: WebInquiry): Promise<WebInquiryOutcome>;
}

// Tipos de la respuesta del agente que usa la Server Action del chat.
export type { WebChatListingSearch, WebChatReply } from '@norde/infra';

/** El chat del sitio, que habla con apps/agent (ADR 0037). `undefined` si no está configurado. */
export interface ChatSender {
  send(message: WebChatMessage): Promise<WebChatOutcome>;
}

export type CompanyLogoVariant = 'light' | 'dark';

export interface Container {
  readonly database: DatabaseConnection;
  /**
   * Un logo que Norde cargó en el panel (Mi empresa), para el header y el footer: el común o el de
   * fondos oscuros (tema oscuro).
   */
  companyLogo(variant: CompanyLogoVariant): ReturnType<GetCompanyLogo['execute']>;
  readonly properties: PropertiesUseCases;
  readonly developments: DevelopmentsUseCases;
  readonly sharedListings: SharedListingsUseCases;
  readonly inquiries: InquirySender | undefined;
  readonly searchSubscriptions: SearchSubscriptionsUseCases;
  readonly subscriptions: SubscriptionSender | undefined;
  readonly chat: ChatSender | undefined;
  readonly chatMonitoring: ChatMonitoringUseCases;
  /** Límite por IP y bloqueo de los formularios y del login del admin (ADR 0063). */
  readonly ipGuard: RequestIpGuard;
}

function createStorage(env: Env) {
  if (env.STORAGE_DRIVER !== 's3') return new LocalFileStorage(env.STORAGE_LOCAL_DIR);
  // `getEnv` ya exigió estas variables con STORAGE_DRIVER=s3.
  return new S3FileStorage({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION ?? 'auto',
    bucket: env.S3_BUCKET ?? '',
    prefix: env.S3_PREFIX,
    accessKeyId: env.S3_ACCESS_KEY_ID ?? '',
    secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? '',
  });
}

function createContainer(): Container {
  const env = getEnv();
  const database = createDatabase({ url: env.DATABASE_URL, applicationName: 'norde-web' });
  connectErrorLog(database);
  const properties = new DrizzlePropertySearchQuery(database.db);
  const settings = new DrizzleCompanySettingsRepository(database.db, new SystemClock());
  // La web muestra también las reservadas, con su portada "Reservado".
  const search = new SearchProperties({ properties, settings, audience: 'web' });
  const detail = new GetPropertyDetail({ properties, audience: 'web' });
  const map = new GetPublicPropertyMap({ properties, settings });
  const facets = new GetPublicSearchFacets({ properties, settings });
  const locations = new SearchPublicLocations({
    locations: new DrizzlePublicLocationQuery(database.db),
  });
  const developments = new DrizzlePublishedDevelopmentQuery(database.db);
  const storage = createStorage(env);
  const photo = new GetPublicPhoto({ properties, developments, storage });
  const companyLogo = new GetCompanyLogo({ settings, storage });
  const searchDevelopments = new SearchPublishedDevelopments({ developments });
  const developmentDetail = new GetPublishedDevelopment({ developments });
  const developmentLocations = new ListPublishedDevelopmentLocations({ developments });
  const featuredDevelopment = new GetFeaturedDevelopment({ developments });
  const sharedListings = createSharedListings(database);
  return {
    database,
    companyLogo: (variant) =>
      companyLogo.execute({ which: variant === 'dark' ? 'company-dark' : 'company' }, WEB_ACTOR),
    properties: {
      search: (input) => search.execute(input, WEB_ACTOR),
      detail: (input) => detail.execute(input, WEB_ACTOR),
      photo: (input) => photo.execute(input, WEB_ACTOR),
      map: (input) => map.execute(input, WEB_ACTOR),
      facets: (input) => facets.execute(input, WEB_ACTOR),
      locations: (input) => locations.execute(input, WEB_ACTOR),
    },
    developments: {
      search: (input) => searchDevelopments.execute(input, WEB_ACTOR),
      detail: (input) => developmentDetail.execute(input, WEB_ACTOR),
      locations: (input) => developmentLocations.execute(input, WEB_ACTOR),
      featured: () => featuredDevelopment.execute({}, WEB_ACTOR),
    },
    sharedListings,
    inquiries:
      env.INQUIRY_WEBHOOK_URL && env.INQUIRY_WEBHOOK_SECRET
        ? new WebInquiryClient({ url: env.INQUIRY_WEBHOOK_URL, secret: env.INQUIRY_WEBHOOK_SECRET })
        : undefined,
    searchSubscriptions: createSearchSubscriptions(database),
    subscriptions:
      env.SUBSCRIPTION_WEBHOOK_URL && env.INQUIRY_WEBHOOK_SECRET
        ? new WebSearchSubscriptionClient({
            url: env.SUBSCRIPTION_WEBHOOK_URL,
            secret: env.INQUIRY_WEBHOOK_SECRET,
          })
        : undefined,
    chat:
      env.AGENT_CHAT_URL && env.AGENT_CHAT_SECRET
        ? new WebChatClient({ url: env.AGENT_CHAT_URL, secret: env.AGENT_CHAT_SECRET })
        : undefined,
    chatMonitoring: createChatMonitoring(database),
    ipGuard: createRequestIpGuard(env),
  };
}

function createRequestIpGuard(env: Env): RequestIpGuard {
  const guard = new IpGuard(
    {
      enabled: env.IP_GUARD_ENABLED,
      blockMs: env.IP_GUARD_BLOCK_MINUTES * 60_000,
      exemptIps: env.IP_GUARD_EXEMPT_IPS,
      limits: {
        login: env.IP_GUARD_LOGIN,
        account: env.IP_GUARD_ACCOUNT,
        token: env.IP_GUARD_TOKEN,
        forms: env.IP_GUARD_FORMS,
      },
    },
    { now: Date.now, logger: getLogger() },
  );
  const ipOf = (headers: Headers) => clientIpFromHeaders(headers, env.IP_GUARD_TRUST_PROXY);
  return {
    hit: (headers, group) => guard.hit(ipOf(headers), group),
    check: (headers) => guard.check(ipOf(headers)),
  };
}

/**
 * Desde acá, cada `error` y `fatal` del logger también se guarda en la base (ADR 0061). Si guardar
 * falla, se avisa con `warn`, que no vuelve a entrar al log de errores.
 */
function connectErrorLog(database: DatabaseConnection): void {
  const clock = new SystemClock();
  const record = new RecordErrorLog({
    errors: new DrizzleErrorLogRepository(database.db),
    ids: new UuidV7IdGenerator(),
    clock,
  });
  setErrorLogSink(
    createPinoErrorLogSink({
      app: 'web',
      record: (input) => record.execute(input, ERROR_LOG_ACTOR),
      onFailure: (failure) => {
        getLogger().warn({ err: failure }, 'Could not store an error in the error log');
      },
      onThrottled: (dropped) => {
        getLogger().warn({ dropped }, 'Error log throttled: errors not stored');
      },
    }),
  );
}

function createChatMonitoring(database: DatabaseConnection): ChatMonitoringUseCases {
  const ids = new UuidV7IdGenerator();
  const clock = new SystemClock();
  const uow = createConversationsUnitOfWork(database.db, { ids, clock });
  const record = new RecordAiLimitHit({ uow, ids, clock });
  const report = new ReportAiLimitSettings({ uow, clock });
  return {
    limitHit: (input) => record.execute(input, CHAT_MONITORING_ACTOR),
    reportLimits: (values) => report.execute({ source: 'web', values }, CHAT_MONITORING_ACTOR),
  };
}

function createSharedListings(database: DatabaseConnection): SharedListingsUseCases {
  const ids = new UuidV7IdGenerator();
  const clock = new SystemClock();
  const uow = createClientsUnitOfWork(database.db, { ids, clock });
  const tokens = new RandomSharedListingTokens();
  const directory = new DrizzleDirectory(database.db);
  const agents = { names: (userIds: readonly string[]) => directory.names('user', userIds) };
  const get = new GetSharedListing({ uow, tokens, agents, clock });
  const open = new OpenSharedListing({ uow, tokens, ids, clock });
  const react = new ReactToSharedListing({ uow, tokens, ids, clock });
  const unsubscribe = new UnsubscribeFromFollowUps({ uow, tokens, clock });
  return {
    get: (input) => get.execute(input, SHARED_LISTING_ACTOR),
    open: (input) => open.execute(input, SHARED_LISTING_ACTOR),
    react: (input) => react.execute(input, SHARED_LISTING_ACTOR),
    unsubscribe: (input) => unsubscribe.execute(input, SHARED_LISTING_ACTOR),
  };
}

function createSearchSubscriptions(database: DatabaseConnection): SearchSubscriptionsUseCases {
  const ids = new UuidV7IdGenerator();
  const clock = new SystemClock();
  const uow = createClientsUnitOfWork(database.db, { ids, clock });
  const tokens = new RandomSharedListingTokens();
  const get = new GetSearchSubscription({ uow, tokens, clock });
  const confirm = new ConfirmSearchSubscription({
    uow,
    tokens,
    assignee: new DrizzleDefaultAssignee(database.db),
    ids,
    clock,
  });
  return {
    get: (input) => get.execute(input, SUBSCRIPTION_ACTOR),
    confirm: (input) => confirm.execute(input, SUBSCRIPTION_ACTOR),
  };
}

let container: Container | undefined;

/** Se crea al primer uso y se reutiliza durante toda la vida del proceso. */
export function getContainer(): Container {
  container ??= createContainer();
  return container;
}
