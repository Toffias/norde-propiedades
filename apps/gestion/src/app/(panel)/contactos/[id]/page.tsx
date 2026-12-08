import {
  ListClientActivityQuerySchema,
  ListClientFeaturedQuerySchema,
  ListClientHistoryQuerySchema,
  ListClientOpportunitiesQuerySchema,
  ListClientRelationsQuerySchema,
  ListClientSavedSearchesQuerySchema,
  type ClientDetail,
  type SavedSearchDetail,
} from '@norde/core/clients/contracts';
import {
  ListOwnedPropertiesQuerySchema,
  ListPanelPropertiesQuerySchema,
} from '@norde/core/properties/contracts';
import { Card } from '@norde/ui/components/card';
import { SectionCard } from '@norde/ui/components/section-card';
import { DataTableError } from '@norde/ui/components/data-table';
import {
  ArrowLeftIcon,
  HandshakeIcon,
  HousePlusIcon,
  SearchIcon,
  StarIcon,
  type LucideIcon,
} from 'lucide-react';
import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import type { ReactNode } from 'react';

import { getContainer } from '../../../../container';
import { ClientActivityTimeline } from '../../../../features/clients/components/client-activity-timeline';
import { ClientDetailHeader } from '../../../../features/clients/components/client-detail-header';
import { ClientDetailSections } from '../../../../features/clients/components/client-detail-sections';
import {
  ClientDetailTabs,
  type ClientDetailTab,
  type ClientDetailTabItem,
} from '../../../../features/clients/components/client-detail-tabs';
import { ClientHistoryGrid } from '../../../../features/clients/components/client-history-grid';
import { ClientNoteComposer } from '../../../../features/clients/components/client-note-composer';
import { ClientOfferProperties } from '../../../../features/clients/components/client-offer-properties';
import {
  ClientFeaturedGrid,
  ClientOpportunitiesGrid,
  ClientOwnedPropertiesGrid,
  ClientSavedSearchesGrid,
} from '../../../../features/clients/components/client-record-grids';
import { clientName } from '../../../../features/clients/client-format';
import {
  CLIENT_ACTIVITY_ERROR_MESSAGES,
  CLIENT_DETAIL_ERROR_MESSAGES,
  CLIENT_FEATURED_ERROR_MESSAGES,
  CLIENT_HISTORY_ERROR_MESSAGES,
  CLIENT_OPPORTUNITIES_ERROR_MESSAGES,
  CLIENT_SAVED_SEARCHES_ERROR_MESSAGES,
  GET_SAVED_SEARCH_ERROR_MESSAGES,
} from '../../../../features/clients/messages';
import { messageForError } from '../../../../lib/errors';
import { parseListParams, unprefixedParams, type SearchParams } from '../../../../lib/list-params';
import { parsePanelParams, type PanelData } from '../../../../lib/panel-params';
import { requireSession } from '../../../../lib/session';

/** Las pestañas que se unificaron: sus links viejos (avisos, favoritos) abren la nueva. */
const MERGED_TABS: Readonly<Record<string, ClientDetailTab>> = {
  oportunidades: 'busquedas',
  envios: 'destacadas',
  ofrecer: 'destacadas',
  propiedades: 'propietario',
};

function tabFrom(params: SearchParams, available: readonly ClientDetailTab[]): ClientDetailTab {
  const raw = params.tab;
  const value = Array.isArray(raw) ? raw[0] : raw;
  const wanted = value === undefined ? undefined : (MERGED_TABS[value] ?? value);
  return available.find((tab) => tab === wanted) ?? 'detalles';
}

/** Los params de la grilla de abajo de una pestaña con dos: llevan este prefijo. */
const OFFER_PARAMS = 'offer';
const OPPORTUNITY_PARAMS = 'opp';

/** Solo los params de una pestaña: los de la ficha (`tab`) no llegan al contract de la query. */
function pick(params: SearchParams, keys: readonly string[]): SearchParams {
  return Object.fromEntries(keys.map((key) => [key, params[key]]));
}

const PAGING = ['page', 'pageSize', 'sort'] as const;

export async function generateMetadata({
  params,
}: {
  readonly params: Promise<{ readonly id: string }>;
}): Promise<Metadata> {
  const { actor } = await requireSession();
  const { id } = await params;
  const detail = await getContainer().clients.getClientDetail.execute({ clientId: id }, actor);
  return { title: detail.isOk() ? `${clientName(detail.value.name)} · Contactos` : 'Contacto' };
}

export default async function ContactDetailPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly id: string }>;
  readonly searchParams: Promise<SearchParams>;
}) {
  const { actor } = await requireSession();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const { clients, properties, identity } = getContainer();
  const result = await clients.getClientDetail.execute({ clientId: id }, actor);
  if (result.isErr()) {
    if (result.error.type === 'ClientNotFound' || result.error.type === 'InvalidInput') {
      notFound();
    }
    // Se unificó con otro: los datos (y el historial de los dos) están en el principal.
    if (result.error.type === 'ClientMerged') {
      redirect(`/contactos/${result.error.clientId}` as Route);
    }
    return <DataTableError message={messageForError(result.error, CLIENT_DETAIL_ERROR_MESSAGES)} />;
  }
  const detail = result.value;
  const seesProperties = actor.can('properties:read');

  // El contador de "Propietario" sale del módulo properties: una página de una fila.
  // Los estados y motivos, para cambiar el estado o cerrar la oportunidad desde la tarjeta.
  const opportunityActions = detail.activeOpportunity?.can;
  const actsOnOpportunity =
    opportunityActions !== undefined && (opportunityActions.update || opportunityActions.reassign);
  const [owned, favorites, opportunityConfig] = await Promise.all([
    seesProperties
      ? properties.listOwnedProperties.execute({ clientId: detail.id, pageSize: 1 }, actor)
      : undefined,
    identity.getFavoriteIds.execute({ entityType: 'client', ids: [detail.id] }, actor),
    actsOnOpportunity ? clients.getOpportunityConfiguration.execute(actor) : undefined,
  ]);
  const { counts } = detail;
  const tabs: readonly ClientDetailTabItem[] = [
    { id: 'detalles' },
    { id: 'actividad', count: counts.activity },
    { id: 'busquedas', count: counts.savedSearches },
    { id: 'destacadas', count: counts.featured },
    ...(seesProperties
      ? [{ id: 'propietario' as const, count: owned?.isOk() ? owned.value.total : undefined }]
      : []),
    ...(detail.can.viewHistory ? [{ id: 'historial' as const }] : []),
  ];
  const tab = tabFrom(
    query,
    tabs.map((item) => item.id),
  );

  return (
    <div className="flex flex-col gap-5">
      <Link
        href="/contactos"
        className="inline-flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeftIcon className="h-4 w-4" />
        Volver a contactos
      </Link>

      <ClientDetailHeader
        detail={detail}
        canPickAgents={actor.can('users:read')}
        favorite={favorites.isOk() && favorites.value.has(detail.id)}
        opportunityCatalog={
          opportunityConfig?.isOk() === true ? opportunityConfig.value : undefined
        }
      />
      <ClientDetailTabs clientId={detail.id} active={tab} tabs={tabs} />

      <TabContent tab={tab} detail={detail} counts={counts} query={query} />
    </div>
  );
}

/** La pestaña activa: solo se consulta lo que se muestra. */
async function TabContent({
  tab,
  detail,
  counts,
  query,
}: {
  readonly tab: ClientDetailTab;
  readonly detail: ClientDetail;
  readonly counts: ClientDetail['counts'];
  readonly query: SearchParams;
}) {
  const { actor, profile } = await requireSession();
  const { clients, properties } = getContainer();
  const clientId = detail.id;
  const card = (body: ReactNode) => <Card className="gap-0 overflow-hidden p-0">{body}</Card>;
  const section = (title: string, icon: LucideIcon, body: ReactNode) => (
    <SectionCard title={title} icon={icon} className="overflow-hidden" bodyClassName="p-0">
      {body}
    </SectionCard>
  );

  switch (tab) {
    case 'detalles': {
      const page = query.relPage;
      const { value: relationsQuery } = parseListParams(ListClientRelationsQuerySchema, {
        clientId,
        pageSize: '10',
        ...(page === undefined ? {} : { page }),
      });
      const relations = await clients.listClientRelations.execute(relationsQuery, actor);
      return (
        <ClientDetailSections
          detail={detail}
          relations={relations.isOk() ? relations.value : undefined}
        />
      );
    }
    case 'actividad': {
      const { value: activityQuery } = parseListParams(ListClientActivityQuerySchema, {
        ...pick(query, [...PAGING, 'kind']),
        clientId,
      });
      const page = await clients.listClientActivity.execute(activityQuery, actor);
      return (
        <div className="flex flex-col gap-4">
          {detail.can.edit && <ClientNoteComposer clientId={clientId} />}
          {card(
            page.isErr() ? (
              <DataTableError
                message={messageForError(page.error, CLIENT_ACTIVITY_ERROR_MESSAGES)}
              />
            ) : (
              <ClientActivityTimeline page={page.value} kind={activityQuery.kind} />
            ),
          )}
        </div>
      );
    }
    case 'busquedas': {
      // Arriba las búsquedas guardadas (con su panel); abajo las oportunidades, con params propios.
      const { value: searchesQuery } = parseListParams(ListClientSavedSearchesQuerySchema, {
        ...pick(query, [...PAGING, 'view']),
        clientId,
      });
      const { value: opportunitiesQuery } = parseListParams(ListClientOpportunitiesQuerySchema, {
        ...unprefixedParams(query, OPPORTUNITY_PARAMS, PAGING),
        clientId,
      });
      const panel = parsePanelParams(query);
      const [searches, opportunities, searchPanel] = await Promise.all([
        clients.listClientSavedSearches.execute(searchesQuery, actor),
        clients.listClientOpportunities.execute(opportunitiesQuery, actor),
        panel?.kind === 'edit'
          ? clients.getSavedSearch.execute({ clientId, savedSearchId: panel.id }, actor)
          : undefined,
      ]);
      const detailPanel: PanelData<SavedSearchDetail> | undefined =
        panel?.kind !== 'edit' || searchPanel === undefined
          ? undefined
          : searchPanel.isOk()
            ? { id: panel.id, ok: true, value: searchPanel.value }
            : {
                id: panel.id,
                ok: false,
                message: messageForError(searchPanel.error, GET_SAVED_SEARCH_ERROR_MESSAGES),
              };
      return (
        <div className="flex flex-col gap-5">
          {section(
            'Búsquedas guardadas',
            SearchIcon,
            searches.isErr() ? (
              <DataTableError
                message={messageForError(searches.error, CLIENT_SAVED_SEARCHES_ERROR_MESSAGES)}
              />
            ) : (
              <ClientSavedSearchesGrid
                clientId={clientId}
                page={searches.value}
                sort={searchesQuery.sort}
                view={searchesQuery.view}
                canEdit={detail.can.edit}
                canTurnOnAutoSend={actor.can('followups:automatic')}
                detail={detailPanel}
                activeOpportunityId={detail.activeOpportunity?.id}
              />
            ),
          )}
          {section(
            `Oportunidades (${counts.opportunities.toLocaleString('es-AR')})`,
            HandshakeIcon,
            opportunities.isErr() ? (
              <DataTableError
                message={messageForError(opportunities.error, CLIENT_OPPORTUNITIES_ERROR_MESSAGES)}
              />
            ) : (
              <ClientOpportunitiesGrid
                page={opportunities.value}
                sort={opportunitiesQuery.sort}
                paramPrefix={OPPORTUNITY_PARAMS}
              />
            ),
          )}
        </div>
      );
    }
    case 'destacadas': {
      // Arriba las destacadas (con si se le enviaron); abajo la cartera para destacarle más.
      const { value: featuredQuery } = parseListParams(ListClientFeaturedQuerySchema, {
        ...pick(query, PAGING),
        clientId,
      });
      const offers = actor.can('properties:read') && detail.can.edit;
      const { value: offerQuery } = parseListParams(
        ListPanelPropertiesQuerySchema,
        unprefixedParams(query, OFFER_PARAMS, [...PAGING, 'q', 'operation', 'propertyType']),
      );
      const [featured, offerPage] = await Promise.all([
        clients.listClientFeatured.execute(featuredQuery, actor),
        offers ? properties.listPanelProperties.execute(offerQuery, actor) : undefined,
      ]);
      const offered =
        offerPage?.isOk() === true
          ? await clients.getFeaturedPropertyIds.execute(
              { clientId, propertyIds: offerPage.value.items.map((row) => row.id) },
              actor,
            )
          : undefined;
      return (
        <div className="flex flex-col gap-5">
          {section(
            'Destacadas',
            StarIcon,
            featured.isErr() ? (
              <DataTableError
                message={messageForError(featured.error, CLIENT_FEATURED_ERROR_MESSAGES)}
              />
            ) : (
              <ClientFeaturedGrid
                clientId={clientId}
                clientDisplayName={clientName(detail.name)}
                page={featured.value}
                canEdit={detail.can.edit}
                canTurnOnAutoSend={actor.can('followups:automatic')}
                canReserve={actor.can('reservations:create')}
                currentUser={{ id: profile.id, name: profile.name }}
                recipients={{
                  emails: detail.emails.map((email) => email.address),
                  phones: detail.phones.map((phone) => phone.number),
                  masked: detail.contactMasked,
                }}
              />
            ),
          )}
          {offerPage !== undefined &&
            section(
              'Ofrecer',
              HousePlusIcon,
              offerPage.isErr() ? (
                <DataTableError message={messageForError(offerPage.error)} />
              ) : (
                <ClientOfferProperties
                  clientId={clientId}
                  page={offerPage.value}
                  sort={offerQuery.sort}
                  filters={{
                    q: offerQuery.q,
                    operation: offerQuery.operation,
                    propertyType: offerQuery.propertyType,
                  }}
                  featuredIds={offered?.isOk() === true ? [...offered.value] : []}
                  canFeature={detail.can.edit}
                  paramPrefix={OFFER_PARAMS}
                />
              ),
            )}
        </div>
      );
    }
    case 'propietario': {
      const { value: ownedQuery } = parseListParams(ListOwnedPropertiesQuerySchema, {
        ...pick(query, PAGING),
        clientId,
      });
      const page = await properties.listOwnedProperties.execute(ownedQuery, actor);
      return card(
        page.isErr() ? (
          <DataTableError message={messageForError(page.error)} />
        ) : (
          <ClientOwnedPropertiesGrid page={page.value} sort={ownedQuery.sort} />
        ),
      );
    }
    case 'historial': {
      const { value: historyQuery } = parseListParams(ListClientHistoryQuerySchema, {
        ...pick(query, [...PAGING, 'from', 'to']),
        clientId,
      });
      const page = await clients.listClientHistory.execute(historyQuery, actor);
      return card(
        page.isErr() ? (
          <DataTableError message={messageForError(page.error, CLIENT_HISTORY_ERROR_MESSAGES)} />
        ) : (
          <ClientHistoryGrid page={page.value} from={historyQuery.from} to={historyQuery.to} />
        ),
      );
    }
  }
}
