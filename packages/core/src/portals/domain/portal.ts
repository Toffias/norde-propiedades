/**
 * Portales donde Norde publica. MercadoLibre usa dos cuentas: el paquete de emprendimientos de ML
 * deja a su cuenta publicando solo emprendimientos, así que las propiedades van por otra.
 * Zonaprop usa una sola cuenta.
 */
export const PORTALS = ['mercadolibre', 'mercadolibre_developments', 'zonaprop'] as const;

export type PortalId = (typeof PORTALS)[number];

/** Qué se publica en cada cuenta: propiedades sueltas o emprendimientos con sus unidades. */
export const LISTING_OWNER_KINDS = ['property', 'development'] as const;

export type ListingOwnerKind = (typeof LISTING_OWNER_KINDS)[number];

/** Plataforma detrás del portal: las cuentas de un mismo proveedor comparten la integración. */
export type PortalProvider = 'mercadolibre' | 'zonaprop';

/**
 * Cómo se vincula la cuenta:
 * - `oauth`: el usuario autoriza a Norde en el portal (MercadoLibre).
 * - `account_code`: Norde ya es integrador del portal y la cuenta se elige por su código
 *   (en Zonaprop, el código de inmobiliaria).
 */
export const PORTAL_CONNECTION_METHODS = ['oauth', 'account_code'] as const;

export type PortalConnectionMethod = (typeof PORTAL_CONNECTION_METHODS)[number];

/**
 * Cómo se arma el aviso de una propiedad:
 * - `operation`: un aviso por operación (en MercadoLibre, venta y alquiler van en categorías
 *   distintas).
 * - `property`: un solo aviso con todas las operaciones con precio (Zonaprop: consume un crédito).
 */
export const LISTING_SCOPES = ['operation', 'property'] as const;

export type ListingScope = (typeof LISTING_SCOPES)[number];

/** Los canales de la bandeja (módulo clients) con que entran las consultas de los portales. */
export type PortalLeadChannel = 'mercadolibre' | 'zonaprop';

export interface PortalDefinition {
  readonly provider: PortalProvider;
  readonly connection: PortalConnectionMethod;
  /** Lo que se publica con la cuenta. Vacío: todavía no publica nada. */
  readonly publishes: readonly ListingOwnerKind[];
  readonly listingScope: ListingScope;
  /**
   * Si el aviso lleva un plan del portal, elegido entre los que tiene contratados la cuenta (en
   * Zonaprop: Simple, Home…; en MercadoLibre: Plata, Oro, Oro Premium). Sin plan, el aviso es simple
   * o destacado (la cuenta de emprendimientos de MercadoLibre).
   */
  readonly choosesPlan: boolean;
  /**
   * Los planes que destacan el aviso, en los portales cuyo plan define simple o destacado
   * (MercadoLibre: los Oro; Plata es simple). Vacío: el plan no cambia el tipo.
   */
  readonly featuredPlans: readonly string[];
  /**
   * El plan de un aviso simple que se publica sin elegir plan (MercadoLibre: Plata). Sin plan por
   * defecto, hay que elegirlo (Zonaprop).
   */
  readonly defaultPlan: string | undefined;
  /** Si reactivar un aviso pausado consume un crédito del plan (Zonaprop sí; MercadoLibre no). */
  readonly resumeConsumesCredit: boolean;
  /**
   * Si se pueden vincular los avisos que la cuenta ya tiene online, publicados por otro sistema
   * (Tokko), sin republicarlos.
   */
  readonly linksExisting: boolean;
  /**
   * Si una unidad de un emprendimiento puede tener su propio aviso, vinculado (en MercadoLibre,
   * Tokko publica cada unidad suelta en la cuenta de propiedades). Si no, las unidades van solo
   * dentro del aviso de su emprendimiento.
   */
  readonly unitsAsListings: boolean;
  /**
   * El canal de la bandeja de consultas con que entran los contactos de sus avisos, si el sistema
   * ya los trae. Sin canal, el portal todavía no trae consultas.
   */
  readonly leadChannel: PortalLeadChannel | undefined;
  /** Si el portal cobra por publicar (en ML, el paquete contratado; en Zonaprop, los créditos). */
  readonly paid: boolean;
  /**
   * Si una vez por día se lee del portal cómo están los avisos, para reflejar los que el portal
   * venció, cerró o pausó por moderación (MercadoLibre), o puso offline (Zonaprop: plan vencido,
   * calidad, un emprendimiento rechazado después de quedar en espera).
   */
  readonly reconciles: boolean;
  /**
   * Si el portal da las visitas y los contactos de cada aviso (MercadoLibre). Se leen en el
   * momento, para la pestaña Difusión.
   */
  readonly stats: boolean;
}

export const PORTAL_CATALOG: Readonly<Record<PortalId, PortalDefinition>> = {
  mercadolibre: {
    provider: 'mercadolibre',
    connection: 'oauth',
    publishes: ['property'],
    listingScope: 'operation',
    // El plan es el tipo de aviso de ML (`listing_type_id`), según los paquetes de la cuenta (ADR 0062).
    choosesPlan: true,
    // Oro especial no se ofrece al publicar: lo traen los avisos vinculados de Tokko.
    featuredPlans: ['gold', 'gold_special', 'gold_premium'],
    defaultPlan: 'silver',
    resumeConsumesCredit: false,
    linksExisting: true,
    unitsAsListings: true,
    leadChannel: 'mercadolibre',
    paid: true,
    reconciles: true,
    stats: true,
  },
  // Un aviso por emprendimiento, con sus unidades en venta como variaciones (ADR 0034).
  mercadolibre_developments: {
    provider: 'mercadolibre',
    connection: 'oauth',
    publishes: ['development'],
    listingScope: 'operation',
    choosesPlan: false,
    featuredPlans: [],
    defaultPlan: undefined,
    resumeConsumesCredit: false,
    linksExisting: false,
    unitsAsListings: false,
    leadChannel: 'mercadolibre',
    paid: true,
    reconciles: true,
    stats: true,
  },
  zonaprop: {
    provider: 'zonaprop',
    connection: 'account_code',
    publishes: ['property', 'development'],
    listingScope: 'property',
    choosesPlan: true,
    featuredPlans: [],
    defaultPlan: undefined,
    resumeConsumesCredit: true,
    linksExisting: true,
    unitsAsListings: false,
    leadChannel: 'zonaprop',
    paid: true,
    reconciles: true,
    stats: false,
  },
};

export function isPortalId(value: string): value is PortalId {
  return PORTALS.some((portal) => portal === value);
}

/**
 * Simple o destacado según el plan, en los portales cuyo plan lo define (MercadoLibre). En los
 * demás, o sin plan, `undefined`: el tipo queda el que se eligió.
 */
export function listingTypeOfPlan(
  portal: PortalId,
  plan: string | undefined,
): 'simple' | 'featured' | undefined {
  const { choosesPlan, featuredPlans } = PORTAL_CATALOG[portal];
  if (!choosesPlan || plan === undefined || featuredPlans.length === 0) return undefined;
  return featuredPlans.includes(plan) ? 'featured' : 'simple';
}

/**
 * El plan con que se pide un aviso: el elegido o, si es simple y el portal tiene uno por defecto
 * (MercadoLibre: Plata), ese. Un destacado sin plan no se resuelve: hay que elegir cuál.
 */
export function requestedPlan(
  portal: PortalId,
  request: { readonly plan: string | undefined; readonly listingType: 'simple' | 'featured' },
): string | undefined {
  if (request.plan !== undefined) return request.plan;
  const { choosesPlan, defaultPlan } = PORTAL_CATALOG[portal];
  return choosesPlan && request.listingType === 'simple' ? defaultPlan : undefined;
}

/** Si la cuenta publica ese tipo de aviso. */
export function portalPublishes(portal: PortalId, kind: ListingOwnerKind): boolean {
  return PORTAL_CATALOG[portal].publishes.includes(kind);
}
