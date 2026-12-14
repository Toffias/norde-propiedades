import type {
  ChangeListingPlanError,
  ChangeListingTypeError,
  ConnectPortalAccountWithCodeError,
  DisconnectPortalAccountError,
  EnablePortalLeadNotificationsError,
  GetPortalCreditsError,
  GetListingStatsError,
  GetPortalPackagesError,
  GetPropertyListingsError,
  LinkDevelopmentListingError,
  LinkPortalListingError,
  ListPortalAccountsError,
  ListRemoteDevelopmentsError,
  ListRemoteListingsError,
  PauseListingError,
  RequestDevelopmentPublicationError,
  RequestPublicationError,
  ResumeListingError,
  ResyncListingError,
  SetPortalAccountEnabledError,
  StartPortalConnectionError,
  UnpublishListingError,
} from '@norde/core/portals';
import type { PortalPackageContentValue, PortalValue } from '@norde/core/portals/contracts';

import type { ErrorMessages } from '../../lib/errors';

import type { ConnectionOutcome } from './oauth-flow';

// Errores esperados de los casos de uso de portales → mensajes para la UI.

const FORBIDDEN = 'No tenés permiso para conectar ni activar las cuentas de portales.';
const NOT_CONFIGURED =
  'Falta configurar la app de MercadoLibre en el servidor (MERCADOLIBRE_CLIENT_ID, MERCADOLIBRE_CLIENT_SECRET y MERCADOLIBRE_REDIRECT_URI).';
const ZONAPROP_NOT_CONFIGURED =
  'Faltan las credenciales de Zonaprop en el servidor (ZONAPROP_API_URL, ZONAPROP_CLIENT_ID y ZONAPROP_CLIENT_SECRET), o Zonaprop las rechazó.';
const NOT_CONNECTED = 'La cuenta no está conectada. Conectala primero.';
const WRONG_METHOD = 'Esa cuenta se conecta de otra forma. Recargá la página y probá de nuevo.';
/** Los avisos online se leen de Zonaprop o de MercadoLibre: el mensaje no nombra el portal. */
const PORTAL_READ_NOT_CONFIGURED =
  'Faltan las credenciales del portal en el servidor, o el portal las rechazó: revisá la cuenta en Mi empresa → Portales.';
const PORTAL_READ_UNAVAILABLE = 'El portal no respondió. Probá de nuevo en unos minutos.';
/** Un aviso que existe pero es de otra cuenta del portal (#321). */
const OTHER_ACCOUNT_LISTING =
  'Ese aviso es de otra cuenta del portal, no de la que está conectada en Mi empresa → Portales: no se puede vincular.';
const ZONAPROP_UNAVAILABLE = 'Zonaprop no respondió. Probá de nuevo en unos minutos.';

export const PORTAL_LABELS: Readonly<Record<PortalValue, string>> = {
  mercadolibre: 'MercadoLibre · Propiedades',
  mercadolibre_developments: 'MercadoLibre · Emprendimientos',
  zonaprop: 'Zonaprop',
};

/** El nombre del sitio, para "Ver en …". */
export const PORTAL_SITE_NAMES: Readonly<Record<PortalValue, string>> = {
  mercadolibre: 'MercadoLibre',
  mercadolibre_developments: 'MercadoLibre',
  zonaprop: 'Zonaprop',
};

export const PORTAL_DESCRIPTIONS: Readonly<Record<PortalValue, string>> = {
  mercadolibre:
    'Cuenta de MercadoLibre activada como inmobiliaria, con un paquete de publicaciones. Publica las propiedades.',
  mercadolibre_developments:
    'Otra cuenta, con el paquete de emprendimientos de MercadoLibre: publica cada emprendimiento con sus unidades. Esa cuenta no puede publicar propiedades sueltas.',
  zonaprop:
    'La inmobiliaria de Norde en Zonaprop, con sus créditos de publicación. Se conecta con el código de inmobiliaria. Cada propiedad se publica como un solo aviso con todas sus operaciones, con el plan que se elija en la ficha.',
};

export const START_CONNECTION_ERROR_MESSAGES = {
  Forbidden: FORBIDDEN,
  ValidationFailed: 'Ese portal no existe.',
  WrongConnectionMethod: WRONG_METHOD,
  PortalNotConfigured: NOT_CONFIGURED,
} satisfies ErrorMessages<StartPortalConnectionError>;

const ACCOUNT_CHANGED =
  'Esa es otra cuenta del portal que la de los avisos publicados: quedarían sin poder actualizarse. Volvé a conectar la misma cuenta, o dá de baja los avisos antes de cambiarla.';

export const CODE_CONNECTION_ERROR_MESSAGES = {
  Forbidden: FORBIDDEN,
  ValidationFailed: (error) => error.issues[0] ?? 'Revisá el código de inmobiliaria.',
  WrongConnectionMethod: WRONG_METHOD,
  PortalNotConfigured: ZONAPROP_NOT_CONFIGURED,
  PortalAccountNotFound:
    'Zonaprop no tiene una inmobiliaria con ese código asociada a Norde. Revisá el código, o pedile a Zonaprop que la asocie al integrador.',
  PortalAccountBlocked:
    'Zonaprop tiene bloqueada esa inmobiliaria. Hay que regularizarla con el ejecutivo de cuentas de Zonaprop.',
  PortalUnavailable: ZONAPROP_UNAVAILABLE,
  PortalAccountInUse: 'Esa cuenta ya está conectada en otra tarjeta.',
  PortalAccountChanged: ACCOUNT_CHANGED,
} satisfies ErrorMessages<ConnectPortalAccountWithCodeError>;

const ZONAPROP_UNLINKED =
  'La inmobiliaria dejó de estar asociada a Norde en Zonaprop. Pedile a tu ejecutivo de cuentas de Zonaprop que la vuelva a asociar al integrador.';

export const CREDITS_ERROR_MESSAGES = {
  Forbidden: 'No tenés permiso para ver los créditos del portal.',
  ValidationFailed: (error) => error.issues[0] ?? 'Ese portal no existe.',
  PortalNotConnected: NOT_CONNECTED,
  PortalNotConfigured: PORTAL_READ_NOT_CONFIGURED,
  PortalAccountUnlinked: ZONAPROP_UNLINKED,
  PortalUnavailable: 'No pudimos consultar los créditos: el portal no respondió. Probá más tarde.',
} satisfies ErrorMessages<GetPortalCreditsError>;

export const PACKAGES_ERROR_MESSAGES = {
  Forbidden: 'No tenés permiso para ver los paquetes del portal.',
  ValidationFailed: 'Ese portal no existe.',
  WrongConnectionMethod: 'Este portal no informa paquetes.',
  PortalNotConnected: NOT_CONNECTED,
  PortalUnavailable: 'No pudimos consultar el cupo: MercadoLibre no respondió. Probá más tarde.',
  PortalCredentialsMissing:
    'MercadoLibre pide volver a conectar la cuenta para consultar el cupo de sus paquetes.',
} satisfies ErrorMessages<GetPortalPackagesError>;

export const LISTING_STATS_ERROR_MESSAGES = {
  Forbidden: 'No tenés permiso para ver las estadísticas del aviso.',
  ValidationFailed: 'No encontramos la publicación.',
  ListingNotFound: 'No encontramos la publicación.',
  ListingStatsNotAvailable: 'Este portal no informa estadísticas.',
  PortalUnavailable: 'No pudimos leer las visitas: el portal no respondió. Probá más tarde.',
  PortalCredentialsMissing:
    'El portal pide volver a conectar la cuenta para leer las visitas (Mi empresa → Portales).',
  RemoteListingOfOtherAccount:
    'No se ven las visitas: el aviso es de otra cuenta del portal, no de la conectada en Mi empresa → Portales.',
} satisfies ErrorMessages<GetListingStatsError>;

/** Para qué sirve cada paquete de MercadoLibre. */
export const PACKAGE_CONTENT_LABELS: Readonly<Record<PortalPackageContentValue, string>> = {
  publications: 'Publicaciones',
  upgrades: 'Destaques',
  developments: 'Emprendimientos',
};

/** El tipo de aviso de un cupo de MercadoLibre (`listing_type_id`). */
export function packageTierLabel(tier: string): string {
  const labels: Readonly<Record<string, string>> = {
    silver: 'Plata (simple)',
    gold: 'Oro',
    gold_premium: 'Oro Premium (destacado)',
  };
  return labels[tier] ?? planLabel(tier);
}

export const PORTAL_ACCOUNT_ERROR_MESSAGES = {
  Forbidden: FORBIDDEN,
  ValidationFailed: 'Ese portal no existe.',
  PortalNotConnected: NOT_CONNECTED,
} satisfies ErrorMessages<
  DisconnectPortalAccountError | SetPortalAccountEnabledError | ListPortalAccountsError
>;

/** El mensaje de la vuelta de MercadoLibre (`?conexion=`), o `undefined` si no es uno conocido. */
export const CONNECTION_OUTCOME_MESSAGES: Readonly<Record<ConnectionOutcome, string>> = {
  ok: 'Cuenta conectada. Activala para que se pueda publicar con ella.',
  AuthorizationDenied: 'No autorizaste a Norde en MercadoLibre, así que la cuenta no se conectó.',
  ValidationFailed: 'MercadoLibre no devolvió el código de autorización. Probá de nuevo.',
  Forbidden: FORBIDDEN,
  WrongConnectionMethod: WRONG_METHOD,
  InvalidAuthorizationState:
    'La conexión venció o se abrió en otra pestaña. Volvé a tocar "Conectar" y autorizá en los próximos 10 minutos.',
  PortalNotConfigured: NOT_CONFIGURED,
  PortalAuthorizationRejected:
    'MercadoLibre rechazó la autorización. Volvé a tocar "Conectar" y probá de nuevo.',
  PortalUnavailable: 'MercadoLibre no respondió. Probá de nuevo en unos minutos.',
  PortalAccountInUse:
    'Esa cuenta de MercadoLibre ya está conectada en la otra tarjeta. Propiedades y emprendimientos necesitan cuentas distintas.',
  PortalAccountChanged: ACCOUNT_CHANGED,
};

export function connectionOutcomeMessage(value: string | undefined) {
  if (value === undefined) return undefined;
  const entry = Object.entries(CONNECTION_OUTCOME_MESSAGES).find(([key]) => key === value);
  return entry ? { ok: value === 'ok', message: entry[1] } : undefined;
}

const FORBIDDEN_PUBLISH = 'No tenés permiso para publicar en portales.';
const LISTING_NOT_FOUND = 'No encontramos esa publicación. Recargá la página.';
const LISTING_CLOSED =
  'El aviso está dado de baja: para volver a mostrarlo, publicalo de nuevo (es un aviso nuevo).';

/** Los planes de MercadoLibre: su tipo de aviso (ADR 0062). */
const MERCADOLIBRE_PLAN_LABELS: Readonly<Record<string, string>> = {
  silver: 'Plata',
  gold: 'Oro',
  gold_premium: 'Oro Premium',
  gold_special: 'Oro especial',
};

/**
 * `DESTACADO_COMBO` → `Destacado combo`; `gold_premium` → `Oro Premium`. Los planes los define el
 * portal.
 */
export function planLabel(plan: string): string {
  const mercadoLibre = MERCADOLIBRE_PLAN_LABELS[plan];
  if (mercadoLibre !== undefined) return mercadoLibre;
  const words = plan.toLowerCase().split('_').filter(Boolean).join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const PLAN_MESSAGES = {
  PlanNotOffered: (error: { readonly plan: string }) =>
    `La cuenta no tiene el plan ${planLabel(error.plan)} para este tipo de aviso. Elegí otro.`,
  NoCreditsLeft: (error: { readonly plan: string }) =>
    `No quedan créditos del plan ${planLabel(error.plan)}. Elegí otro plan o cargá créditos en el portal.`,
  PortalNotConfigured:
    'Faltan las credenciales del portal en el servidor, o el portal las rechazó (Mi empresa → Portales).',
  PortalAccountUnlinked: ZONAPROP_UNLINKED,
  PortalUnavailable:
    'El portal no respondió al consultar los créditos. Probá de nuevo en unos minutos.',
} as const;

export const PUBLICATION_ERROR_MESSAGES = {
  Forbidden: FORBIDDEN_PUBLISH,
  ValidationFailed: (error) => error.issues[0] ?? 'Revisá la operación y el tipo de aviso.',
  PortalNotEnabled: (error) =>
    `La cuenta de ${PORTAL_LABELS[error.portal]} no está conectada o está desactivada (Mi empresa → Portales).`,
  PortalNotForProperties: 'Esa cuenta publica emprendimientos, no propiedades sueltas.',
  PropertyNotFound: 'No encontramos la propiedad. Puede que la hayan eliminado.',
  UnitPublishedWithDevelopment:
    'Las unidades se publican dentro de su emprendimiento, desde la ficha del emprendimiento.',
  PropertyNotAvailable: 'Solo se publica una propiedad disponible.',
  OperationNotOffered: 'La propiedad no ofrece esa operación.',
  PriceRequired:
    'El portal exige un precio: cargalo en la operación y sacale "precio a consultar".',
  MissingListingData: (error) => `Faltan datos para el portal: ${error.problems.join(' ')}`,
  PlanRequired: 'Elegí el plan del aviso.',
  ...PLAN_MESSAGES,
  PortalUnavailable:
    'El portal no respondió al revisar los créditos y los avisos online. Probá de nuevo en unos minutos.',
  ListingAlreadyExists: 'Esa propiedad ya está publicada en ese portal.',
  ListingAlreadyOnPortal: (error) =>
    error.listings.length === 1
      ? 'El portal ya tiene online un aviso de esta propiedad que publicó otro sistema. Vinculalo en vez de publicar otro: un aviso nuevo lo duplicaría y gastaría un crédito.'
      : `El portal ya tiene online ${String(error.listings.length)} avisos de esta propiedad que publicó otro sistema. Elegí cuál vincular en vez de publicar otro: un aviso nuevo los duplicaría y gastaría un crédito.`,
  ListingsCheckUnavailable:
    'No pudimos revisar los avisos online del portal para ver si esta propiedad ya está publicada. Probá de nuevo en unos minutos; si publicás igual, puede quedar un aviso duplicado.',
  ListingNotClosed: 'Esa propiedad ya está publicada en ese portal.',
} satisfies ErrorMessages<RequestPublicationError>;

const DEVELOPMENT_NOT_FOUND = 'No encontramos el emprendimiento. Puede que lo hayan eliminado.';
const NOT_FOR_DEVELOPMENTS = 'Esa cuenta no publica emprendimientos.';

export const DEVELOPMENT_PUBLICATION_ERROR_MESSAGES = {
  Forbidden: FORBIDDEN_PUBLISH,
  ValidationFailed: (error) => error.issues[0] ?? 'Revisá el plan del aviso.',
  PortalNotEnabled: (error) =>
    `La cuenta de ${PORTAL_LABELS[error.portal]} no está conectada o está desactivada (Mi empresa → Portales).`,
  PortalNotForDevelopments: NOT_FOR_DEVELOPMENTS,
  DevelopmentNotFound: DEVELOPMENT_NOT_FOUND,
  DevelopmentNotMarketing:
    'Solo se publica un emprendimiento "Comercializando". Cambiale el estado en la ficha.',
  NoPublishableUnits:
    'El emprendimiento no tiene unidades disponibles con precio: el portal pide al menos una.',
  MissingListingData: (error) => `Faltan datos para el portal: ${error.problems.join(' ')}`,
  PlanRequired: 'Elegí el plan del aviso.',
  ...PLAN_MESSAGES,
  ListingAlreadyExists: 'Ese emprendimiento ya está publicado en ese portal.',
  ListingNotClosed: 'Ese emprendimiento ya está publicado en ese portal.',
} satisfies ErrorMessages<RequestDevelopmentPublicationError>;

export const LISTING_ERROR_MESSAGES = {
  PropertyNotAvailable: PUBLICATION_ERROR_MESSAGES.PropertyNotAvailable,
  ListingAlreadyOnPortal: (error) =>
    `Ya hay avisos de esta propiedad en Mercado Libre (${error.listings.map((listing) => listing.remoteId).join(', ')}). Revisalos antes de volver a publicar. Se detuvo el reintento para evitar duplicados.`,
  ListingsCheckUnavailable:
    'No pudimos confirmar que no haya otro aviso. Revisá la cuenta de Mercado Libre y volvé a intentar.',
  Forbidden: FORBIDDEN_PUBLISH,
  ValidationFailed: LISTING_NOT_FOUND,
  ListingNotFound: LISTING_NOT_FOUND,
  ListingClosed: LISTING_CLOSED,
  ListingTypeFixed:
    'Este aviso no se pasa a simple o destacado: lo define su plan o el paquete del portal. Cambiá el plan.',
  // Reactivar un aviso de Zonaprop consume un crédito de su plan.
  ...PLAN_MESSAGES,
} satisfies ErrorMessages<
  | PauseListingError
  | ResumeListingError
  | UnpublishListingError
  | ChangeListingTypeError
  | ResyncListingError
>;

export const PLAN_CHANGE_ERROR_MESSAGES = {
  Forbidden: FORBIDDEN_PUBLISH,
  ValidationFailed: (error) => error.issues[0] ?? LISTING_NOT_FOUND,
  ListingNotFound: LISTING_NOT_FOUND,
  ListingClosed: LISTING_CLOSED,
  PortalNotEnabled: (error) =>
    `La cuenta de ${PORTAL_LABELS[error.portal]} no está conectada o está desactivada (Mi empresa → Portales).`,
  ...PLAN_MESSAGES,
} satisfies ErrorMessages<ChangeListingPlanError>;

export const PROPERTY_LISTINGS_ERROR_MESSAGES = {
  Forbidden: 'No tenés permiso para ver la difusión en portales.',
  ValidationFailed: 'No encontramos la propiedad.',
} satisfies ErrorMessages<GetPropertyListingsError>;

export const REMOTE_LISTINGS_ERROR_MESSAGES = {
  Forbidden: 'No tenés permiso para ver los avisos del portal.',
  ValidationFailed: (error) => error.issues[0] ?? 'Revisá la página.',
  PortalNotConnected: NOT_CONNECTED,
  PortalNotConfigured: PORTAL_READ_NOT_CONFIGURED,
  PortalUnavailable: PORTAL_READ_UNAVAILABLE,
  RemoteListingOfOtherAccount: OTHER_ACCOUNT_LISTING,
} satisfies ErrorMessages<ListRemoteListingsError>;

export const LINK_LISTING_ERROR_MESSAGES = {
  Forbidden: FORBIDDEN_PUBLISH,
  ValidationFailed: (error) => error.issues[0] ?? 'Revisá el link del aviso.',
  PortalNotEnabled: (error) =>
    `La cuenta de ${PORTAL_LABELS[error.portal]} no está conectada o está desactivada (Mi empresa → Portales).`,
  PropertyNotFound: 'No encontramos la propiedad. Puede que la hayan eliminado.',
  UnitPublishedWithDevelopment:
    'Las unidades se vinculan con su emprendimiento, desde la ficha del emprendimiento.',
  RemoteListingNotFound:
    'El portal no tiene online (ni pausado) un aviso con ese número en la cuenta de Norde. Revisá el link.',
  RemoteListingOfOtherAccount: OTHER_ACCOUNT_LISTING,
  RemoteListingIsDevelopment:
    'Ese aviso es un emprendimiento: vinculalo desde la ficha del emprendimiento, en Difusión.',
  RemoteListingOperationUnknown:
    'MercadoLibre no dice si el aviso es de venta o de alquiler: no se puede vincular. Revisá la categoría del aviso en MercadoLibre.',
  OperationNotOffered: 'La propiedad no ofrece la operación de ese aviso (venta o alquiler).',
  RemoteListingAlreadyLinked: (error) =>
    error.owner.kind === 'development'
      ? 'Ese aviso ya está vinculado a un emprendimiento.'
      : 'Ese aviso ya está vinculado a otra propiedad.',
  ListingAlreadyExists:
    'La propiedad ya tiene un aviso en este portal (para esa operación, en MercadoLibre).',
  PlanRequired: 'El portal no informa el plan de ese aviso: elegilo.',
  PortalNotConfigured: PORTAL_READ_NOT_CONFIGURED,
  PortalUnavailable: PORTAL_READ_UNAVAILABLE,
  PortalRejected: (error) => error.reason,
  PortalCredentialsMissing: 'El portal pide volver a conectar la cuenta (Mi empresa → Portales).',
} satisfies ErrorMessages<LinkPortalListingError>;

export const REMOTE_DEVELOPMENTS_ERROR_MESSAGES = {
  Forbidden: 'No tenés permiso para ver los emprendimientos del portal.',
  ValidationFailed: (error) => error.issues[0] ?? 'Revisá la página.',
  PortalNotConnected: NOT_CONNECTED,
  PortalNotConfigured: ZONAPROP_NOT_CONFIGURED,
  PortalUnavailable: ZONAPROP_UNAVAILABLE,
} satisfies ErrorMessages<ListRemoteDevelopmentsError>;

export const LINK_DEVELOPMENT_ERROR_MESSAGES = {
  Forbidden: FORBIDDEN_PUBLISH,
  ValidationFailed: (error) => error.issues[0] ?? 'Revisá el link del aviso.',
  PortalNotEnabled: (error) =>
    `La cuenta de ${PORTAL_LABELS[error.portal]} no está conectada o está desactivada (Mi empresa → Portales).`,
  PortalNotForDevelopments: NOT_FOR_DEVELOPMENTS,
  DevelopmentNotFound: DEVELOPMENT_NOT_FOUND,
  RemoteListingNotFound:
    'Zonaprop no tiene online un emprendimiento con ese número en la cuenta de Norde. Revisá el link.',
  RemoteListingAlreadyLinked: (error) =>
    error.owner.kind === 'development'
      ? 'Ese aviso ya está vinculado a otro emprendimiento.'
      : 'Ese aviso ya está vinculado a una propiedad.',
  ListingAlreadyExists: 'El emprendimiento ya tiene un aviso en este portal.',
  PlanRequired: 'El portal no informa el plan de ese aviso: elegilo.',
  PortalNotConfigured: ZONAPROP_NOT_CONFIGURED,
  PortalUnavailable: ZONAPROP_UNAVAILABLE,
  PortalRejected: (error) => error.reason,
  PortalCredentialsMissing: 'El portal pide volver a conectar la cuenta (Mi empresa → Portales).',
} satisfies ErrorMessages<LinkDevelopmentListingError>;

export const LEAD_NOTIFICATIONS_ERROR_MESSAGES = {
  Forbidden: FORBIDDEN,
  ValidationFailed: (error) => error.issues[0] ?? 'Ese portal no trae consultas.',
  WrongConnectionMethod:
    'Los avisos de MercadoLibre se configuran en la app de MercadoLibre, no desde acá.',
  PortalNotConnected: NOT_CONNECTED,
  PortalNotConfigured:
    'Falta configurar en el servidor el token de los avisos (ZONAPROP_CALLBACK_TOKEN), o Zonaprop rechazó las credenciales.',
  PortalUnavailable: ZONAPROP_UNAVAILABLE,
} satisfies ErrorMessages<EnablePortalLeadNotificationsError>;

/** Opciones de recuperación, sin asumir el estado de la cola. */
export const AUTOMATIC_RETRY_NOTICES: Readonly<Record<'daily' | 'manual', string>> = {
  daily: 'El aviso entra en la revisión diaria. También podés tocar Sincronizar.',
  manual: 'Podés tocar Sincronizar para volver a intentar.',
};
