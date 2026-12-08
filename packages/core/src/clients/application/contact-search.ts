import { auditCreated, auditUpdated, nextId, type Actor, type IdGenerator } from '../../shared';
import { ContactSearchValuesSchema } from '../contracts';
import type { Client } from '../domain/client';
import { contactSearchFields, mergeContactSearch } from '../domain/contact-saved-search';
import type { Opportunity, OpportunitySearch, OpportunityType } from '../domain/opportunity';
import {
  checkSavedSearchLimit,
  MAX_SAVED_SEARCHES_PER_CLIENT,
  SavedSearch,
} from '../domain/saved-search';

import { clientTarget } from './client-support';
import type { ClientsTransaction } from './ports/clients-transaction';
import { savedSearchAuditState } from './saved-search-support';

export interface ContactSearchInput {
  readonly client: Client;
  readonly opportunity: Opportunity;
  readonly type: OpportunityType;
  readonly search: OpportunitySearch | undefined;
  /** Ya verificadas contra el catálogo. */
  readonly locationIds: readonly string[];
}

/**
 * Deja en el contacto la búsqueda que el cliente le contó al agente de IA, atada a su oportunidad:
 * la crea, o reemplaza los criterios de la que ya tiene esa oportunidad. Si no trae preferencias,
 * es una tasación o el cliente llegó al tope de búsquedas, no hace nada: el registro del contacto
 * sigue igual. Corre dentro de la transacción del registro y audita contra el cliente.
 */
export async function recordContactSearch(
  tx: ClientsTransaction,
  actor: Actor,
  deps: { readonly ids: IdGenerator; readonly now: Date },
  input: ContactSearchInput,
): Promise<void> {
  const { client, opportunity, search } = input;
  if (search === undefined) return;
  const values = ContactSearchValuesSchema.parse({
    operation: search.operation,
    propertyType: search.propertyType,
    currency: search.currency,
  });
  // La operación de la búsqueda, o la de la oportunidad (alquilar, comprar); una tasación no busca.
  const operation = values.operation ?? (input.type === 'appraisal' ? undefined : input.type);
  if (operation === undefined) return;
  const fields = contactSearchFields({
    opportunityId: opportunity.id,
    operation,
    propertyType: values.propertyType,
    currency: values.currency,
    minPriceCents: search.minPriceCents,
    maxPriceCents: search.maxPriceCents,
    minRooms: search.minRooms,
    locationIds: input.locationIds,
    locationText: search.location,
  });
  if (fields === undefined) return;

  // Como mucho 20 vigentes por cliente (regla de SavedSearch): se cargan todas.
  const active = await tx.savedSearches.findActiveByClient(
    client.id,
    MAX_SAVED_SEARCHES_PER_CLIENT,
  );
  const current = active.find((s) => s.fields.opportunityId === opportunity.id);

  if (current) {
    const before = savedSearchAuditState(current);
    const edited = current.edit(mergeContactSearch(current.fields, fields), deps.now);
    // Los criterios ya están normalizados y el envío automático no cambia.
    if (edited.isErr()) throw new Error(`Unexpected saved search edit: ${edited.error.type}`);
    if (!edited.value) return;
    await tx.savedSearches.save(current, actor.id);
    const entry = auditUpdated(
      actor,
      clientTarget('client.saved_search_updated', client.id),
      { savedSearchId: current.id, ...before },
      { savedSearchId: current.id, ...savedSearchAuditState(current) },
    );
    if (entry) await tx.audit.record(entry);
    return;
  }

  if (checkSavedSearchLimit(active.length).isErr()) return;
  const created = SavedSearch.create({
    id: nextId<'SavedSearch'>(deps.ids),
    clientId: client.id,
    fields,
    now: deps.now,
  });
  if (created.isErr()) throw new Error(`Unexpected saved search: ${created.error.reason}`);
  const saved = created.value;
  await tx.savedSearches.save(saved, actor.id);
  await tx.audit.record(
    auditCreated(actor, clientTarget('client.saved_search_created', client.id), {
      savedSearchId: saved.id,
      ...savedSearchAuditState(saved),
    }),
  );
}
