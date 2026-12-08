import { auditAction, nextId, toAuditValue, type Actor, type IdGenerator } from '../../shared';
import type { PropertyInterestProfile } from '../contracts';
import type { Client } from '../domain/client';
import {
  FeaturedListing,
  listingsFeaturedEvent,
  propertiesToFeature,
} from '../domain/featured-listing';
import type { Opportunity } from '../domain/opportunity';
import { MAX_SAVED_SEARCHES_PER_CLIENT } from '../domain/saved-search';
import { bestMatchScore } from '../domain/saved-search-match';

import { clientTarget } from './client-support';
import type { ClientsTransaction } from './ports/clients-transaction';

/**
 * Destaca para el contacto las propiedades que todavía no tenía destacadas, dentro de la
 * transacción: cada una con su coincidencia con la mejor búsqueda guardada, atada a la oportunidad
 * abierta (que se entera por un evento, regla "al reactivar") y en el historial del contacto. La
 * usan "Destacar" y el envío de propiedades, que también las destaca. Devuelve las que agregó.
 */
export async function featureListingsForClient(
  tx: ClientsTransaction,
  input: {
    readonly client: Client;
    readonly propertyIds: readonly string[];
    readonly profiles: ReadonlyMap<string, PropertyInterestProfile>;
    readonly opportunity: Opportunity | undefined;
    readonly actor: Actor;
    readonly ids: IdGenerator;
    readonly now: Date;
  },
): Promise<readonly string[]> {
  const { client, opportunity, actor, now } = input;
  const active = await tx.featured.findActive(client.id, input.propertyIds);
  const added = propertiesToFeature(input.propertyIds, active);
  if (added.length === 0) return added;

  const searches = (
    await tx.savedSearches.findActiveByClient(client.id, MAX_SAVED_SEARCHES_PER_CLIENT)
  ).map((search) => search.criteria);
  for (const propertyId of added) {
    const profile = input.profiles.get(propertyId);
    const listing = FeaturedListing.feature({
      id: nextId<'FeaturedListing'>(input.ids),
      clientId: client.id,
      propertyId,
      opportunityId: opportunity?.id,
      matchScore: profile === undefined ? undefined : bestMatchScore(profile, searches),
      by: actor.id,
      now,
    });
    await tx.featured.save(listing, actor.id);
  }
  if (opportunity) {
    await tx.events.publish([
      listingsFeaturedEvent({
        opportunityId: opportunity.id,
        clientId: client.id,
        propertyIds: added,
        now,
      }),
    ]);
  }
  await tx.audit.record(
    auditAction(actor, clientTarget('client.listings_featured', client.id), {
      propertyIds: { before: null, after: toAuditValue(added) },
      ...(opportunity ? { opportunityId: { before: null, after: opportunity.id } } : {}),
    }),
  );
  return added;
}
