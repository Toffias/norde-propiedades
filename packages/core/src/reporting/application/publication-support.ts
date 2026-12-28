import { canSeePortals, PORTAL_CATALOG, type PortalId } from '../../portals';
import type { Actor } from '../../shared';
import {
  PUBLISHABLE_DEVELOPMENT_STATUS,
  PUBLISHABLE_PROPERTY_STATUS,
  SIMPLE_PLANS,
} from '../domain/publication-buckets';
import type { PublishableStatuses } from './ports/publication-overview-query';

/** Difusión la ve quien puede ver los portales: quien solo mira, publica o los administra. */
export function canSeePublications(actor: Actor): boolean {
  return canSeePortals(actor);
}

export const PUBLISHABLE: PublishableStatuses = {
  property: PUBLISHABLE_PROPERTY_STATUS,
  development: PUBLISHABLE_DEVELOPMENT_STATUS,
};

/**
 * Los planes simples de un portal, o `undefined` si el tipo del aviso ya sale del plan
 * (MercadoLibre): ahí el plan no se mira.
 */
export function simplePlansOf(portal: PortalId): readonly string[] | undefined {
  return PORTAL_CATALOG[portal].featuredPlans.length > 0 ? undefined : SIMPLE_PLANS;
}
