// Contracts del módulo portals (`@norde/core/portals/contracts`): importables desde el cliente.
// Los valores de los enums replican los del dominio (un test verifica que coincidan).

import { z } from 'zod';

export const PORTAL_VALUES = ['mercadolibre', 'mercadolibre_developments', 'zonaprop'] as const;
export const LISTING_OWNER_KIND_VALUES = ['property', 'development'] as const;
export const PORTAL_CONNECTION_METHOD_VALUES = ['oauth', 'account_code'] as const;

export type PortalValue = (typeof PORTAL_VALUES)[number];
export type ListingOwnerKindValue = (typeof LISTING_OWNER_KIND_VALUES)[number];
export type PortalConnectionMethodValue = (typeof PORTAL_CONNECTION_METHOD_VALUES)[number];

export const PortalSchema = z.enum(PORTAL_VALUES);

/** Un aviso que nombró un cliente: su link o su número, y de qué portal es si lo dijo. */
export const FindPropertyByPortalAdInputSchema = z.object({
  reference: z.string().trim().min(1).max(500),
  provider: z.enum(['mercadolibre', 'zonaprop']).optional(),
});
export type FindPropertyByPortalAdInput = z.input<typeof FindPropertyByPortalAdInputSchema>;

export const StartPortalConnectionInputSchema = z.object({ portal: PortalSchema });
export type StartPortalConnectionInput = z.input<typeof StartPortalConnectionInputSchema>;

/**
 * La vuelta del portal después de autorizar: el `code` y el `state` que trae la URL, y el `state`
 * y el verificador PKCE que el panel guardó al empezar.
 */
export const ConnectPortalAccountInputSchema = z.object({
  portal: PortalSchema,
  code: z.string().trim().min(1).max(512),
  state: z.string().trim().min(1).max(256),
  expectedState: z.string().trim().min(1).max(256),
  codeVerifier: z.string().trim().min(43).max(128),
});
export type ConnectPortalAccountInput = z.input<typeof ConnectPortalAccountInputSchema>;

/** Conectar una cuenta por su código (en Zonaprop, el código de inmobiliaria). */
export const ConnectPortalAccountWithCodeInputSchema = z.object({
  portal: PortalSchema,
  accountCode: z
    .string()
    .trim()
    .min(1, 'Ingresá el código de la cuenta.')
    .max(64, 'El código no puede superar los 64 caracteres.'),
});
export type ConnectPortalAccountWithCodeInput = z.input<
  typeof ConnectPortalAccountWithCodeInputSchema
>;

export const PortalInputSchema = z.object({ portal: PortalSchema });
export type PortalInput = z.input<typeof PortalInputSchema>;

/**
 * Desconectar una cuenta. Con `closeListings`, antes se cierran en el portal los avisos vivos de
 * la cuenta (en segundo plano) y recién después se desconecta.
 */
export const DisconnectPortalAccountInputSchema = PortalInputSchema.extend({
  closeListings: z.boolean().default(false),
});
export type DisconnectPortalAccountInput = z.input<typeof DisconnectPortalAccountInputSchema>;

export const PORTAL_PROVIDER_VALUES = ['mercadolibre', 'zonaprop'] as const;

/**
 * Un aviso del portal sobre una de sus cuentas (en MercadoLibre, el `user_id` de la notificación):
 * el proveedor y el ID de la cuenta en el portal.
 */
export const PortalAccountNoticeInputSchema = z.object({
  provider: z.enum(PORTAL_PROVIDER_VALUES),
  externalAccountId: z.string().trim().min(1).max(64),
});
export type PortalAccountNoticeInput = z.input<typeof PortalAccountNoticeInputSchema>;

/** El portal avisó que cambió un aviso de una de sus cuentas (MercadoLibre: `MLA…`). */
export const PortalListingNoticeInputSchema = PortalAccountNoticeInputSchema.extend({
  remoteId: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}\d{1,20}$/),
});
export type PortalListingNoticeInput = z.input<typeof PortalListingNoticeInputSchema>;

export const SetPortalAccountEnabledInputSchema = z.object({
  portal: PortalSchema,
  enabled: z.boolean(),
});
export type SetPortalAccountEnabledInput = z.input<typeof SetPortalAccountEnabledInputSchema>;

/** Una cuenta de portal para Mi empresa → Portales. */
export interface PortalAccountView {
  readonly portal: PortalValue;
  readonly connection: PortalConnectionMethodValue;
  /** Vacío: la cuenta todavía no publica nada. */
  readonly publishes: readonly ListingOwnerKindValue[];
  readonly paid: boolean;
  /** Si se pueden vincular los avisos que la cuenta ya tiene online (Mi empresa → Avisos). */
  readonly linksExisting: boolean;
  readonly isEnabled: boolean;
  readonly isConnected: boolean;
  /** El portal rechazó las credenciales: no sincroniza nada hasta volver a conectarla. */
  readonly needsReconnect: boolean;
  /** `sandbox`: el ambiente de pruebas del portal; sus avisos no se ven en el sitio. */
  readonly environment: PortalEnvironmentValue;
  readonly accountName: string | undefined;
  /** El ID de la cuenta en el portal: en Zonaprop, el código de inmobiliaria. */
  readonly externalAccountId: string | undefined;
  readonly connectedAt: Date | undefined;
  /** Las publicaciones vinculadas a la cuenta (con aviso vivo), por tipo de aviso y estado. */
  readonly linked: Readonly<Record<ListingOwnerKindValue, LinkedListingCountsView>>;
}

/** Cuántas publicaciones vinculadas hay en cada estado. */
export interface LinkedListingCountsView {
  readonly published: number;
  readonly paused: number;
  readonly error: number;
}

/** Lo que devuelve la lista de cuentas: el catálogo es fijo y chico, sin paginar. */
export interface PortalAccountsView {
  readonly accounts: readonly PortalAccountView[];
  /** Si quien mira puede conectar, desconectar y activar. */
  readonly canManage: boolean;
}

/** Lo disponible de un plan de publicación contratado en el portal. */
export interface PortalCreditView {
  readonly plan: string;
  readonly available: number;
  /** Plan sin cupo (paquete ilimitado): siempre se puede elegir. */
  readonly unlimited: boolean;
  readonly contracted: number | undefined;
  readonly publishes: ListingOwnerKindValue;
}

export const PORTAL_PACKAGE_CONTENT_VALUES = ['publications', 'upgrades', 'developments'] as const;
export type PortalPackageContentValue = (typeof PORTAL_PACKAGE_CONTENT_VALUES)[number];

/** El cupo de un tipo de aviso dentro de un paquete (en MercadoLibre: silver, gold, gold_premium). */
export interface PortalPackageQuotaView {
  readonly tier: string;
  readonly total: number;
  readonly used: number;
  readonly remaining: number;
}

/** Un paquete activo de una cuenta conectada por OAuth (MercadoLibre), leído del portal. */
export interface PortalPackageView {
  readonly id: string;
  readonly name: string;
  readonly content: PortalPackageContentValue;
  readonly expiresAt: Date | undefined;
  readonly quotas: readonly PortalPackageQuotaView[];
}

/** Los avisos que se pueden diagnosticar por pedido: es una lectura de soporte, no un listado. */
export const DIAGNOSE_LISTINGS_MAX = 5;

/**
 * Diagnóstico de solo lectura de avisos de una cuenta de MercadoLibre (soporte): los IDs `MLA…` de
 * los avisos a comparar.
 */
export const DiagnosePortalListingsInputSchema = z
  .object({
    portal: z.enum(['mercadolibre', 'mercadolibre_developments']),
    externalIds: z
      .array(
        z
          .string()
          .trim()
          .regex(/^ML[A-Z]\d{6,}$/, 'Usá el número del aviso, como MLA2354398509.'),
      )
      .min(1)
      .max(DIAGNOSE_LISTINGS_MAX),
    includeSecondaryPictures: z.boolean().optional(),
    includeReferenceMatches: z.boolean().optional(),
  })
  .refine(
    (input) =>
      (input.includeSecondaryPictures !== true && input.includeReferenceMatches !== true) ||
      input.externalIds.length === 1,
    { path: ['externalIds'], message: 'Pedí un solo aviso para estas consultas.' },
  );
export type DiagnosePortalListingsInput = z.input<typeof DiagnosePortalListingsInputSchema>;

/** Lo que el portal informa de un aviso, tal cual (sin datos de contacto). */
export interface PortalItemDiagnosisView {
  readonly externalId: string;
  /** `false` si el portal no lo encuentra. */
  readonly found: boolean;
  readonly item: Readonly<Record<string, unknown>> | undefined;
  /** La última moderación del aviso, si tuvo. */
  readonly lastModeration: unknown;
  /** `found`: hay una; `none`: el portal dice que no tuvo; `failed`: no se pudo leer. */
  readonly moderationRead: 'found' | 'none' | 'failed';
  /**
   * Otras lecturas de soporte del aviso, cada una con el status y el cuerpo que dio el portal: las
   * infracciones, los tipos de aviso disponibles, la salud y sus acciones.
   */
  readonly probes: Readonly<Record<string, unknown>>;
}

// ---------- Soporte de Zonaprop ----------

/**
 * Contra qué ambiente del portal trabaja el panel: `sandbox` es el de pruebas de Zonaprop, que no
 * publica en el sitio (sus avisos no tienen página pública).
 */
export const PORTAL_ENVIRONMENT_VALUES = ['production', 'sandbox'] as const;
export type PortalEnvironmentValue = (typeof PORTAL_ENVIRONMENT_VALUES)[number];

export const ZONAPROP_DIAGNOSE_MAX = 5;

/** Un código de aviso de Zonaprop (`codigoAviso`): el nuestro, o el que le puso Tokko. */
const ZonapropCodeSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{1,64}$/, 'Usá el código del aviso en Zonaprop (codigoAviso).');

/**
 * Qué leer de Zonaprop: publicaciones del sistema (su ID, de get_property_listings), códigos de
 * aviso sueltos y, con `includeAccount`, el estado de la cuenta.
 */
export const DiagnoseZonapropInputSchema = z
  .object({
    listingIds: z.array(z.uuid()).max(ZONAPROP_DIAGNOSE_MAX).default([]),
    codes: z
      .array(
        z.object({
          code: ZonapropCodeSchema,
          kind: z.enum(LISTING_OWNER_KIND_VALUES).default('property'),
        }),
      )
      .max(ZONAPROP_DIAGNOSE_MAX)
      .default([]),
    includeAccount: z.boolean().default(false),
  })
  .refine((input) => input.listingIds.length + input.codes.length <= ZONAPROP_DIAGNOSE_MAX, {
    path: ['listingIds'],
    message: `Pedí hasta ${String(ZONAPROP_DIAGNOSE_MAX)} avisos por vez.`,
  })
  .refine((input) => input.includeAccount || input.listingIds.length + input.codes.length > 0, {
    path: ['listingIds'],
    message: 'Pedí al menos un aviso, o el estado de la cuenta.',
  });
export type DiagnoseZonapropInput = z.input<typeof DiagnoseZonapropInputSchema>;

/**
 * Una lectura de soporte: el status HTTP que dio el portal y su cuerpo, sin token, sin secretos y
 * sin datos personales. `unreachable`: el portal no respondió.
 */
export interface PortalProbeView {
  readonly status: number | 'unreachable';
  readonly body: unknown;
  /** Falló el login: el status y el cuerpo son los del login, no los del endpoint. */
  readonly stage?: 'login';
}

/** Lo que Zonaprop dice de un aviso, endpoint por endpoint. */
export interface ZonapropListingDiagnosisView {
  /** El ID de la publicación del sistema, si se pidió por publicación. */
  readonly listingId: string | undefined;
  readonly code: string;
  readonly kind: ListingOwnerKindValue;
  /** Cómo la tiene guardada el sistema, si se pidió por publicación. */
  readonly local: PropertyListingView | undefined;
  readonly probes: Readonly<Record<string, PortalProbeView>>;
}

/** Una publicación pedida que no se pudo leer en Zonaprop, y por qué. */
export interface ZonapropSkippedListingView {
  readonly listingId: string;
  /** No existe, es de otro portal, o nunca llegó a Zonaprop (no tiene código). */
  readonly reason: 'NotFound' | 'OtherPortal' | 'NeverSent';
}

export interface ZonapropDiagnosisView {
  readonly environment: PortalEnvironmentValue;
  /** El código de inmobiliaria de la cuenta conectada. */
  readonly agencyCode: string;
  readonly listings: readonly ZonapropListingDiagnosisView[];
  readonly skipped: readonly ZonapropSkippedListingView[];
  /** Créditos, calidad, reputación, callbacks y si la inmobiliaria sigue asociada a Norde. */
  readonly account: Readonly<Record<string, PortalProbeView>> | undefined;
}

export const ZONAPROP_TEST_LEAD_EVENTS = ['CONTACTO', 'CONTACTO_MENSAJE'] as const;

/**
 * Una consulta de prueba sobre un aviso, solo en el sandbox de Zonaprop: o la publicación del
 * sistema, o el código del aviso.
 */
export const SendZonapropTestLeadInputSchema = z
  .object({
    listingId: z.uuid().optional(),
    code: ZonapropCodeSchema.optional(),
    event: z.enum(ZONAPROP_TEST_LEAD_EVENTS).default('CONTACTO_MENSAJE'),
  })
  .refine((input) => (input.listingId === undefined) !== (input.code === undefined), {
    path: ['listingId'],
    message: 'Indicá la publicación o el código del aviso, uno de los dos.',
  });
export type SendZonapropTestLeadInput = z.input<typeof SendZonapropTestLeadInputSchema>;

export interface ZonapropTestLeadView {
  readonly code: string;
  readonly event: (typeof ZONAPROP_TEST_LEAD_EVENTS)[number];
  /** Lo que respondió Zonaprop al generar el evento. */
  readonly response: PortalProbeView;
}

/** Los avisos pedidos y los paquetes de la cuenta (activos y vencidos), tal cual los da el portal. */
export interface PortalListingsDiagnosisView {
  readonly items: readonly PortalItemDiagnosisView[];
  readonly packages: unknown;
  /** El estado de la cuenta para publicar, sin datos personales; `undefined` si no se pudo leer. */
  readonly account: Readonly<Record<string, unknown>> | undefined;
  /**
   * Otras lecturas de soporte de la cuenta, cada una con el status y el cuerpo que dio el portal: las
   * aplicaciones con permiso sobre la cuenta, los avisos del portal al vendedor y el cupo Plata.
   */
  readonly accountProbes: Readonly<Record<string, unknown>>;
}

// ---------- Publicaciones ----------

export const LISTING_STATUS_VALUES = [
  'pending',
  'processing',
  'payment_required',
  'published',
  'paused',
  'error',
  'unpublished',
] as const;
export const LISTING_INTENT_VALUES = ['active', 'paused', 'closed'] as const;
export const LISTING_TYPE_VALUES = ['simple', 'featured'] as const;
export const LISTING_OPERATION_VALUES = ['sale', 'rent', 'temporary_rent'] as const;

export type ListingStatusValue = (typeof LISTING_STATUS_VALUES)[number];
export type ListingIntentValue = (typeof LISTING_INTENT_VALUES)[number];
export type ListingTypeValue = (typeof LISTING_TYPE_VALUES)[number];
export type ListingOperationValue = (typeof LISTING_OPERATION_VALUES)[number];

export const LISTING_SCOPE_VALUES = ['operation', 'property'] as const;
export type ListingScopeValue = (typeof LISTING_SCOPE_VALUES)[number];

/** El código de un plan del portal (en Zonaprop, `SIMPLE`, `HOME`…; en MercadoLibre, `silver`, `gold`…). */
export const PortalPlanSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_]{1,64}$/, 'Ese plan no existe en el portal.');

/**
 * Publicar una propiedad en un portal (o volver a publicarla). En los portales con un aviso por
 * operación (ML) se elige la operación y simple o destacado; en los de un aviso por propiedad
 * (Zonaprop), el plan.
 */
export const RequestPublicationInputSchema = z.object({
  propertyId: z.uuid(),
  portal: PortalSchema.default('mercadolibre'),
  operation: z.enum(LISTING_OPERATION_VALUES).optional(),
  listingType: z.enum(LISTING_TYPE_VALUES).default('simple'),
  plan: PortalPlanSchema.optional(),
  /**
   * Publicar aunque el portal ya tenga online avisos de la propiedad que no son de Norde, o aunque no
   * se hayan podido revisar: lo decide quien publica, después de verlos (un aviso adicional).
   */
  allowDuplicate: z.boolean().default(false),
});
export type RequestPublicationInput = z.input<typeof RequestPublicationInputSchema>;

export const ListingIdInputSchema = z.object({ listingId: z.uuid() });
export type ListingIdInput = z.input<typeof ListingIdInputSchema>;

export const ValidateMercadoLibreListingInputSchema = ListingIdInputSchema.extend({
  expectedSellerId: z.string().regex(/^\d+$/),
  compareWithoutAttribute: z
    .string()
    .regex(/^[A-Z][A-Z0-9_]{0,99}$/)
    .optional(),
});
export type ValidateMercadoLibreListingInput = z.input<
  typeof ValidateMercadoLibreListingInputSchema
>;

export const ChangeListingTypeInputSchema = z.object({
  listingId: z.uuid(),
  listingType: z.enum(LISTING_TYPE_VALUES),
});
export type ChangeListingTypeInput = z.input<typeof ChangeListingTypeInputSchema>;

export const ChangeListingPlanInputSchema = z.object({
  listingId: z.uuid(),
  plan: PortalPlanSchema,
});
export type ChangeListingPlanInput = z.input<typeof ChangeListingPlanInputSchema>;

export const PropertyListingsInputSchema = z.object({ propertyId: z.uuid() });
export type PropertyListingsInput = z.input<typeof PropertyListingsInputSchema>;

export const DevelopmentListingsInputSchema = z.object({ developmentId: z.uuid() });
export type DevelopmentListingsInput = z.input<typeof DevelopmentListingsInputSchema>;

/** Las publicaciones de una propiedad o de un emprendimiento. */
export const ListingOwnerInputSchema = z.union([
  PropertyListingsInputSchema,
  DevelopmentListingsInputSchema,
]);
export type ListingOwnerInput = z.input<typeof ListingOwnerInputSchema>;

/**
 * Publicar un emprendimiento con sus unidades disponibles en un portal (o volver a publicarlo), con
 * el plan elegido entre los de emprendimientos de la cuenta.
 */
export const RequestDevelopmentPublicationInputSchema = z.object({
  developmentId: z.uuid(),
  portal: PortalSchema,
  plan: PortalPlanSchema.optional(),
});
export type RequestDevelopmentPublicationInput = z.input<
  typeof RequestDevelopmentPublicationInputSchema
>;

/** Un portal donde se puede publicar la propiedad. */
export interface PortalPublishingView {
  readonly portal: PortalValue;
  readonly listingScope: ListingScopeValue;
  readonly choosesPlan: boolean;
  /** El plan que se propone para un aviso nuevo (MercadoLibre: Plata). Sin él, se elige. */
  readonly defaultPlan: string | undefined;
  /** Si se puede vincular un aviso que ya está online (lo publicó Tokko). */
  readonly linksExisting: boolean;
  /** Si una unidad de un emprendimiento puede tener su propio aviso (MercadoLibre). */
  readonly unitsAsListings: boolean;
}

/** Una publicación en la pestaña Difusión de la ficha. */
export interface PropertyListingView {
  readonly id: string;
  readonly portal: PortalValue;
  /** Sin operación: el aviso lleva todas las operaciones de la propiedad. */
  readonly operation: ListingOperationValue | undefined;
  readonly listingType: ListingTypeValue;
  readonly plan: string | undefined;
  readonly status: ListingStatusValue;
  readonly intent: ListingIntentValue;
  readonly externalId: string | undefined;
  readonly permalink: string | undefined;
  readonly lastError: string | undefined;
  /** Vía de recuperación si el portal no respondió. La ficha desconoce el estado de la cola. */
  readonly automaticRetry: 'daily' | 'manual' | undefined;
  readonly lastSyncedAt: Date | undefined;
  readonly publishedAt: Date | undefined;
}

/**
 * Las visitas y los contactos de un aviso, leídos del portal: los de los últimos `days` días y las
 * visitas desde que se publicó. Una cantidad que el portal no dio es `null`.
 */
export interface ListingStatsView {
  readonly listingId: string;
  readonly days: number;
  readonly totalVisits: number | null;
  readonly visits: number | null;
  readonly questions: number | null;
  readonly phoneViews: number | null;
  readonly whatsapp: number | null;
}

/**
 * La pestaña Difusión: las publicaciones y los portales donde se puede publicar esta propiedad (o
 * este emprendimiento).
 */
export interface PropertyListingsView {
  readonly listings: readonly PropertyListingView[];
  /** Cuentas activas que publican ese tipo de aviso, y cómo se arma su aviso. */
  readonly portals: readonly PortalPublishingView[];
  readonly canPublish: boolean;
  /** Los portales conectados a su ambiente de pruebas: sus avisos no tienen página pública. */
  readonly sandboxPortals: readonly PortalValue[];
}

// ---------- Avisos que ya están en el portal (Tokko) ----------

export const MAX_REMOTE_LISTINGS_PAGE_SIZE = 50;

/** Los avisos online de la cuenta, para vincularlos (Mi empresa → Portales). */
export const ListRemoteListingsInputSchema = z.object({
  portal: PortalSchema,
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_REMOTE_LISTINGS_PAGE_SIZE).default(20),
});
export type ListRemoteListingsInput = z.input<typeof ListRemoteListingsInputSchema>;

/**
 * El aviso del portal: su ID, o el link que se copia del portal.
 * - MercadoLibre: `MLA1592938055`, o un link con `MLA-1592938055-…` (queda `MLA1592938055`).
 * - Zonaprop: el número, o el link que termina en él (`…-59617389.html`).
 */
export const RemoteListingIdSchema = z
  .string()
  .trim()
  .transform((value) => {
    const mercadoLibre = /\b(ML[A-Z])-?(\d{6,})/i.exec(value);
    if (mercadoLibre) return `${(mercadoLibre[1] ?? '').toUpperCase()}${mercadoLibre[2] ?? ''}`;
    return /(\d{4,})(?:\.html)?\/?(?:[?#].*)?$/.exec(value)?.[1];
  })
  .pipe(z.string({ error: 'Pegá el link del aviso o su número.' }));

/** Vincular un aviso que ya está online a una propiedad, sin republicarlo. */
export const LinkPortalListingInputSchema = z.object({
  portal: PortalSchema,
  propertyId: z.uuid(),
  remoteId: RemoteListingIdSchema,
  /** El plan, si el portal no lo informa en el aviso. */
  plan: PortalPlanSchema.optional(),
});
export type LinkPortalListingInput = z.input<typeof LinkPortalListingInputSchema>;

/** Un aviso online del portal, con la propiedad que le corresponde por código. */
export interface RemoteListingView {
  readonly remoteId: string;
  readonly title: string;
  /** La operación del aviso, en los portales con un aviso por operación (MercadoLibre). */
  readonly operation: ListingOperationValue | undefined;
  readonly reference: string | undefined;
  readonly plan: string | undefined;
  readonly location: string | undefined;
  readonly permalink: string | undefined;
  readonly isDevelopment: boolean;
  /** Pausado en el portal: se puede vincular, pero no se muestra hasta reactivarlo. */
  readonly paused: boolean;
  /** La propiedad con el mismo código de referencia, si hay una. */
  readonly match:
    { readonly propertyId: string; readonly code: string; readonly title: string } | undefined;
  /** Ya vinculado: la publicación del sistema que lo maneja, y de qué es. */
  readonly linked: { readonly listingId: string; readonly owner: ListingOwnerView } | undefined;
}

/** De qué es una publicación: una propiedad o un emprendimiento. */
export interface ListingOwnerView {
  readonly kind: ListingOwnerKindValue;
  readonly id: string;
}

/** Los emprendimientos online de la cuenta, para vincularlos (Mi empresa → Portales). */
export const ListRemoteDevelopmentsInputSchema = ListRemoteListingsInputSchema;
export type ListRemoteDevelopmentsInput = z.input<typeof ListRemoteDevelopmentsInputSchema>;

/** Un emprendimiento online del portal, con el de Norde que le corresponde por código. */
export interface RemoteDevelopmentView {
  readonly remoteId: string;
  readonly title: string;
  readonly reference: string | undefined;
  readonly plan: string | undefined;
  readonly location: string | undefined;
  readonly permalink: string | undefined;
  readonly unitCount: number;
  /** El emprendimiento con el mismo código, si hay uno. */
  readonly match:
    { readonly developmentId: string; readonly code: string; readonly name: string } | undefined;
  /** Ya vinculado: la publicación del sistema que lo maneja. */
  readonly linked: { readonly listingId: string; readonly developmentId: string } | undefined;
}

/** Vincular un emprendimiento que ya está online, con sus unidades, sin republicarlo. */
export const LinkDevelopmentListingInputSchema = z.object({
  portal: PortalSchema,
  developmentId: z.uuid(),
  remoteId: RemoteListingIdSchema,
  /** El plan del aviso; sin elegir, el que informa el portal. */
  plan: PortalPlanSchema.optional(),
});
export type LinkDevelopmentListingInput = z.input<typeof LinkDevelopmentListingInputSchema>;
