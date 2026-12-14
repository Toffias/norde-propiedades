import { accessScope, canActOn, OWNERSHIP_RULES } from '@norde/core/identity';
import { canSeePortals } from '@norde/core/portals';
import { portalRequiredFieldsForType } from '@norde/core/properties';
import {
  ListAttachmentsQuerySchema,
  ListPropertyHistoryQuerySchema,
  ListPropertyReservationsQuerySchema,
  type PanelPropertyDetail,
  type ReservationRow,
} from '@norde/core/properties/contracts';
import {
  PropertyInterestQuerySchema,
  PropertySendsQuerySchema,
} from '@norde/core/clients/contracts';
import { PropertyStatisticsQuerySchema } from '@norde/core/reporting/contracts';
import type { SessionActor } from '@norde/core/identity';
import { Card } from '@norde/ui/components/card';
import { DataTableError } from '@norde/ui/components/data-table';
import { ArrowLeftIcon } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import {
  companyFeatures,
  propertyInternalExtrasEnabled,
  aiDescriptionEnabled,
  getEnv,
  tours360Enabled,
} from '../../../../config/env';
import { getContainer } from '../../../../container';
import { AttachmentsGrid } from '../../../../features/media/components/attachments-grid';
import { DetailSections } from '../../../../features/properties/components/detail/detail-sections';
import { DetailTabs } from '../../../../features/properties/components/detail/detail-tabs';
import { HistoryGrid } from '../../../../features/properties/components/detail/history-grid';
import {
  InterestedGrid,
  SendsGrid,
} from '../../../../features/properties/components/detail/contacts-grids';
import { MediaGallery } from '../../../../features/media/components/media-gallery';
import { PropertyListings } from '../../../../features/portals/components/property-listings';
import { loadListingStats, loadPortalCredits } from '../../../../features/portals/queries';
import { PropertyWebCard } from '../../../../features/publications/components/web-publication-card';
import { PropertyDetailHeader } from '../../../../features/properties/components/detail/property-detail-header';
import { StatisticsView } from '../../../../features/properties/components/detail/statistics-view';
import { ActiveReservationCard } from '../../../../features/properties/components/reservations/active-reservation-card';
import { ReservationsGrid } from '../../../../features/properties/components/reservations/reservations-grid';
import type { DetailPermissions } from '../../../../features/properties/components/detail/permissions';
import { DETAIL_TABS, type DetailTab } from '../../../../features/properties/detail-labels';
import {
  DETAIL_LIST_ERROR_MESSAGES,
  DETAIL_READ_ERROR_MESSAGES,
} from '../../../../features/properties/detail-messages';
import { messageForError } from '../../../../lib/errors';
import { parseListParams, type SearchParams } from '../../../../lib/list-params';
import { requireSession } from '../../../../lib/session';

/** Ítems por tipo del catálogo que se ofrecen como checklist en la ficha. */
const FEATURES_PAGE = 100;
/** La galería entera: una propiedad tiene como mucho 100 ítems. */
const GALLERY_PAGE = 100;

function first(params: SearchParams, key: string): string | undefined {
  const value = params[key];
  return Array.isArray(value) ? value[0] : value;
}

function tabFrom(params: SearchParams): DetailTab {
  const value = first(params, 'tab');
  return DETAIL_TABS.find((tab) => tab === value) ?? 'detalles';
}

function permissionsFor(
  actor: SessionActor['actor'],
  detail: PanelPropertyDetail,
): DetailPermissions {
  const ownership = { ownerId: detail.producer?.id, ownerBranchId: detail.branchId };
  const edit =
    detail.deletedAt === undefined && canActOn(actor, OWNERSHIP_RULES.propertiesUpdate, ownership);
  return {
    edit,
    publish: edit && actor.can('properties:publish'),
    changeProducer: edit && actor.can('properties:change-producer'),
    markAvailable: actor.can('properties:mark-available'),
    export: actor.can('properties:export'),
    history: canActOn(actor, OWNERSHIP_RULES.auditRead, ownership),
    contacts:
      actor.can('clients:read') ||
      actor.can('clients:read-branch') ||
      actor.can('clients:read-all'),
    featureToClient:
      detail.deletedAt === undefined &&
      accessScope(actor, OWNERSHIP_RULES.clientsUpdate) !== undefined,
    reserve: detail.deletedAt === undefined && actor.can('reservations:create'),
    manageReservations: actor.can('reservations:update'),
    reservations: actor.can('reservations:read'),
    portals: getContainer().portals !== undefined && canSeePortals(actor),
  };
}

export async function generateMetadata({
  params,
}: {
  readonly params: Promise<{ readonly id: string }>;
}): Promise<Metadata> {
  const { actor } = await requireSession();
  const { id } = await params;
  const detail = await getContainer().properties.getPanelPropertyDetail.execute(
    { propertyId: id },
    actor,
  );
  return { title: detail.isOk() ? `${detail.value.code} · Propiedades` : 'Propiedad' };
}

export default async function PropertyDetailPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly id: string }>;
  readonly searchParams: Promise<SearchParams>;
}) {
  const session = await requireSession();
  const { actor } = session;
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const container = getContainer();
  const result = await container.properties.getPanelPropertyDetail.execute(
    { propertyId: id },
    actor,
  );
  if (result.isErr()) {
    if (result.error.type === 'PropertyNotFound' || result.error.type === 'InvalidInput') {
      notFound();
    }
    return <DataTableError message={messageForError(result.error, DETAIL_READ_ERROR_MESSAGES)} />;
  }
  const detail = result.value;
  const tab = tabFrom(query);
  const permissions = permissionsFor(actor, detail);
  const [favorites, active] = await Promise.all([
    container.identity.getFavoriteIds.execute({ entityType: 'property', ids: [detail.id] }, actor),
    activeReservation(detail, permissions, actor),
  ]);
  const reservationSubject = {
    propertyId: detail.id,
    code: detail.code,
    operations: detail.operations.map((operation) => operation.operation),
    currentUser: { id: session.profile.id, name: session.profile.name },
  };

  return (
    <div className="flex flex-col gap-5">
      <Link
        href="/propiedades"
        className="inline-flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeftIcon className="h-4 w-4" />
        Volver a propiedades
      </Link>

      <PropertyDetailHeader
        detail={detail}
        permissions={permissions}
        favorite={favorites.isOk() && favorites.value.has(detail.id)}
        reservationSubject={reservationSubject}
      />
      {active !== undefined && (
        <ActiveReservationCard
          reservation={active}
          subject={reservationSubject}
          canManage={permissions.manageReservations}
        />
      )}
      <DetailTabs
        propertyId={detail.id}
        active={tab}
        counts={detail.counts}
        hidden={permissions.portals ? [] : ['difusion']}
      />

      {await renderTab(tab, detail, permissions, actor, query)}
    </div>
  );
}

async function renderTab(
  tab: DetailTab,
  detail: PanelPropertyDetail,
  permissions: DetailPermissions,
  actor: SessionActor['actor'],
  query: SearchParams,
) {
  const { properties, clients, reporting, portals, appraisals } = getContainer();
  const propertyId = detail.id;
  const owner = { kind: 'property', id: propertyId } as const;

  switch (tab) {
    case 'detalles': {
      const [source, configuration, ...features] = await Promise.all([
        // Sin permiso para ver tasaciones, la ficha no muestra la de origen.
        actor.can('appraisals:read')
          ? appraisals.getSourceAppraisal.execute({ propertyId }, actor)
          : undefined,
        properties.getPropertyConfiguration.execute(actor),
        ...(['service', 'room', 'amenity'] as const).map((kind) =>
          properties.listFeatures.execute(
            // En orden alfabético (#268).
            { kind, state: 'active', pageSize: FEATURES_PAGE, sort: 'name' },
            actor,
          ),
        ),
      ]);
      const type = configuration.isOk()
        ? configuration.value.types.find((setting) => setting.propertyType === detail.propertyType)
        : undefined;
      return (
        <DetailSections
          detail={detail}
          sourceAppraisal={source?.isOk() ? source.value : undefined}
          permissions={permissions}
          visibleAttributes={type?.visibleAttributes ?? []}
          catalog={features.flatMap((page) => (page.isOk() ? page.value.items : []))}
          catalogTruncated={features.some(
            (page) => page.isOk() && page.value.total > page.value.items.length,
          )}
          showCustomAttributes={companyFeatures().customAttributes}
          showInternalExtras={propertyInternalExtrasEnabled()}
          portalRequired={portalRequiredFieldsForType(detail.propertyType)}
          aiDescription={aiDescriptionEnabled()}
        />
      );
    }
    case 'multimedia': {
      const gallery = await properties.listMedia.execute({ owner, pageSize: GALLERY_PAGE }, actor);
      if (gallery.isErr()) return <TabError error={gallery.error} />;
      return (
        <MediaGallery
          owner={owner}
          items={gallery.value.items}
          canEdit={permissions.edit}
          tours360={tours360Enabled()}
          watermark={companyFeatures().watermark}
        />
      );
    }
    case 'archivos': {
      const { value } = parseListParams(ListAttachmentsQuerySchema.omit({ owner: true }), query);
      const page = await properties.listAttachments.execute({ ...value, owner }, actor);
      if (page.isErr()) return <TabError error={page.error} />;
      return (
        <Card className="gap-0 overflow-hidden p-0">
          <AttachmentsGrid
            owner={owner}
            page={page.value}
            sort={value.sort}
            canEdit={permissions.edit}
          />
        </Card>
      );
    }
    case 'historial': {
      if (!permissions.history) return <TabError error={{ type: 'Forbidden' }} />;
      const { value } = parseListParams(ListPropertyHistoryQuerySchema, { ...query, propertyId });
      const page = await properties.listPropertyHistory.execute(value, actor);
      if (page.isErr()) return <TabError error={page.error} />;
      return (
        <Card className="gap-0 overflow-hidden p-0">
          <HistoryGrid
            page={page.value}
            category={value.category}
            from={value.from}
            to={value.to}
          />
        </Card>
      );
    }
    case 'contactos': {
      if (!permissions.contacts) return <TabError error={{ type: 'Forbidden' }} />;
      const view = first(query, 'vista') === 'envios' ? 'envios' : 'interesados';
      if (view === 'envios') {
        const { value } = parseListParams(PropertySendsQuerySchema, { ...query, propertyId });
        const page = await clients.listPropertySends.execute(value, actor);
        if (page.isErr()) return <TabError error={page.error} />;
        return (
          <Card className="gap-0 overflow-hidden p-0">
            <SendsGrid propertyId={propertyId} page={page.value} />
          </Card>
        );
      }
      const { value } = parseListParams(PropertyInterestQuerySchema, { ...query, propertyId });
      const page = await clients.listPropertyInterestedClients.execute(value, actor);
      if (page.isErr()) return <TabError error={page.error} />;
      return (
        <Card className="gap-0 overflow-hidden p-0">
          <InterestedGrid
            propertyId={propertyId}
            page={page.value}
            canFeature={permissions.featureToClient}
          />
        </Card>
      );
    }
    case 'reservas': {
      if (!permissions.reservations) return <TabError error={{ type: 'Forbidden' }} />;
      const { value } = parseListParams(ListPropertyReservationsQuerySchema, {
        ...query,
        propertyId,
      });
      const page = await properties.listPropertyReservations.execute(value, actor);
      if (page.isErr()) return <TabError error={page.error} />;
      return (
        <Card className="gap-0 overflow-hidden p-0">
          <ReservationsGrid page={page.value} sort={value.sort} />
        </Card>
      );
    }
    case 'estadisticas': {
      const { value } = parseListParams(PropertyStatisticsQuerySchema, {
        propertyId,
        months: first(query, 'meses'),
      });
      const statistics = await reporting.getPropertyStatistics.execute(value, actor);
      if (statistics.isErr()) return <TabError error={statistics.error} />;
      return <StatisticsView statistics={statistics.value} months={value.months} />;
    }
    case 'difusion': {
      if (!permissions.portals || !portals) return <TabError error={{ type: 'Forbidden' }} />;
      const listings = await portals.getPropertyListings.execute({ propertyId }, actor);
      if (listings.isErr()) return <TabError error={listings.error} />;
      // Los planes (y sus créditos) de los portales que los piden, leídos del portal en el momento.
      // Los planes y las visitas de cada aviso, leídos de los portales en el momento.
      const [plans, stats] = await Promise.all([
        loadPortalCredits(listings.value.portals.filter((p) => p.choosesPlan).map((p) => p.portal)),
        loadListingStats(listings.value.listings),
      ]);
      return (
        <div className="flex flex-col gap-5">
          <PropertyWebCard
            propertyId={propertyId}
            slug={detail.slug}
            siteUrl={getEnv().PUBLIC_SITE_URL}
            publishedOnWeb={detail.publication.publishedOnWeb}
            isPubliclyListed={detail.isPubliclyListed}
            canPublish={permissions.publish}
          />
          <PropertyListings
            propertyId={propertyId}
            operations={detail.operations.map((operation) => operation.operation)}
            view={{
              ...listings.value,
              canPublish: listings.value.canPublish && detail.deletedAt === undefined,
            }}
            isUnit={detail.development !== undefined}
            isAvailable={detail.status === 'available' && detail.deletedAt === undefined}
            plans={plans}
            stats={stats}
          />
        </div>
      );
    }
  }
}

/** La reserva activa, para la tarjeta de la ficha. Solo una propiedad reservada la tiene. */
async function activeReservation(
  detail: PanelPropertyDetail,
  permissions: DetailPermissions,
  actor: SessionActor['actor'],
): Promise<ReservationRow | undefined> {
  if (!permissions.reservations || detail.status !== 'reserved') return undefined;
  const result = await getContainer().properties.getActiveReservation.execute(
    { propertyId: detail.id },
    actor,
  );
  return result.isOk() ? result.value : undefined;
}

function TabError({ error }: { readonly error: { readonly type: string } }) {
  return (
    <Card className="gap-0 overflow-hidden p-0">
      <DataTableError message={messageForError(error, DETAIL_LIST_ERROR_MESSAGES)} />
    </Card>
  );
}
