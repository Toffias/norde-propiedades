import { accessScope, canActOn, OWNERSHIP_RULES, type SessionActor } from '@norde/core/identity';
import { canSeePortals } from '@norde/core/portals';
import {
  ListAttachmentsQuerySchema,
  ListDevelopmentHistoryQuerySchema,
  ListPanelPropertiesQuerySchema,
  type DevelopmentDetail,
  type PropertyType,
} from '@norde/core/properties/contracts';
import { Card } from '@norde/ui/components/card';
import { DataTableError } from '@norde/ui/components/data-table';
import { ArrowLeftIcon } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import {
  companyFeatures,
  developmentChancesEnabled,
  getEnv,
  tours360Enabled,
} from '../../../../config/env';
import { getContainer } from '../../../../container';
import {
  DevelopmentDetailHeader,
  type DevelopmentDetailPermissions,
} from '../../../../features/developments/components/development-detail-header';
import { DevelopmentChancesSection } from '../../../../features/developments/components/development-chances-section';
import { DevelopmentHistoryGrid } from '../../../../features/developments/components/development-history-grid';
import { DevelopmentSections } from '../../../../features/developments/components/development-sections';
import { DevelopmentTabs } from '../../../../features/developments/components/development-tabs';
import { UnitsGrid } from '../../../../features/developments/components/units-grid';
import { DevelopmentListings } from '../../../../features/portals/components/property-listings';
import { PROPERTY_LISTINGS_ERROR_MESSAGES } from '../../../../features/portals/messages';
import { loadListingStats, loadPortalCredits } from '../../../../features/portals/queries';
import { DEVELOPMENT_TABS, type DevelopmentTab } from '../../../../features/developments/labels';
import { DEVELOPMENT_READ_ERROR_MESSAGES } from '../../../../features/developments/messages';
import { AttachmentsGrid } from '../../../../features/media/components/attachments-grid';
import { DevelopmentWebCard } from '../../../../features/publications/components/web-publication-card';
import { MediaGallery } from '../../../../features/media/components/media-gallery';
import { MEDIA_LIST_ERROR_MESSAGES } from '../../../../features/media/messages';
import { PROPERTY_LIST_ERROR_MESSAGES } from '../../../../features/properties/messages';
import { messageForError } from '../../../../lib/errors';
import { parseListParams, type SearchParams } from '../../../../lib/list-params';
import { requireSession } from '../../../../lib/session';

/** Ítems por tipo del catálogo que se ofrecen como checklist en la ficha. */
const FEATURES_PAGE = 100;
/** La galería entra en una página: tiene como mucho 100 ítems. */
const GALLERY_PAGE = 100;

function first(params: SearchParams, key: string): string | undefined {
  const value = params[key];
  return Array.isArray(value) ? value[0] : value;
}

function tabFrom(params: SearchParams): DevelopmentTab {
  const value = first(params, 'tab');
  const tab = DEVELOPMENT_TABS.find((candidate) => candidate === value) ?? 'detalles';
  // Con la derivación por chances apagada, un link viejo a la pestaña abre los detalles.
  return tab === 'derivacion' && !developmentChancesEnabled() ? 'detalles' : tab;
}

function permissionsFor(
  actor: SessionActor['actor'],
  detail: DevelopmentDetail,
): DevelopmentDetailPermissions {
  const ownership = { ownerId: detail.producer?.id, ownerBranchId: detail.branchId };
  const edit =
    detail.deletedAt === undefined &&
    canActOn(actor, OWNERSHIP_RULES.developmentsUpdate, ownership);
  return {
    edit,
    delete: actor.can('developments:delete'),
    addUnits: edit && actor.can('properties:create'),
    // Destacar saca al destacado anterior, que puede ser de otro: pide editar todos.
    feature:
      detail.deletedAt === undefined &&
      accessScope(actor, OWNERSHIP_RULES.developmentsUpdate) === 'all',
    history: canActOn(actor, OWNERSHIP_RULES.auditRead, ownership),
  };
}

/** La pestaña Difusión: con la difusión activa y permiso para ver los portales. */
function showsPortals(actor: SessionActor['actor']): boolean {
  return getContainer().portals !== undefined && canSeePortals(actor);
}

export async function generateMetadata({
  params,
}: {
  readonly params: Promise<{ readonly id: string }>;
}): Promise<Metadata> {
  const { actor } = await requireSession();
  const { id } = await params;
  const detail = await getContainer().properties.getDevelopmentDetail.execute(
    { developmentId: id },
    actor,
  );
  return { title: detail.isOk() ? `${detail.value.name} · Emprendimientos` : 'Emprendimiento' };
}

export default async function DevelopmentDetailPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly id: string }>;
  readonly searchParams: Promise<SearchParams>;
}) {
  const { actor } = await requireSession();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const result = await getContainer().properties.getDevelopmentDetail.execute(
    { developmentId: id },
    actor,
  );
  if (result.isErr()) {
    if (result.error.type === 'DevelopmentNotFound' || result.error.type === 'InvalidInput') {
      notFound();
    }
    return (
      <DataTableError message={messageForError(result.error, DEVELOPMENT_READ_ERROR_MESSAGES)} />
    );
  }
  const detail = result.value;
  const tab = tabFrom(query);
  const permissions = permissionsFor(actor, detail);
  const favorites = await getContainer().identity.getFavoriteIds.execute(
    { entityType: 'development', ids: [detail.id] },
    actor,
  );

  return (
    <div className="flex flex-col gap-5">
      <Link
        href="/emprendimientos"
        className="inline-flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeftIcon className="h-4 w-4" />
        Volver a emprendimientos
      </Link>

      <DevelopmentDetailHeader
        detail={detail}
        permissions={permissions}
        favorite={favorites.isOk() && favorites.value.has(detail.id)}
      />
      <DevelopmentTabs
        developmentId={detail.id}
        active={tab}
        unitCount={detail.unitCount}
        showHistory={permissions.history}
        showDiffusion={showsPortals(actor)}
        showChances={developmentChancesEnabled()}
      />

      {await renderTab(tab, detail, permissions, actor, query)}
    </div>
  );
}

async function renderTab(
  tab: DevelopmentTab,
  detail: DevelopmentDetail,
  permissions: DevelopmentDetailPermissions,
  actor: SessionActor['actor'],
  query: SearchParams,
) {
  const { properties } = getContainer();
  const developmentId = detail.id;
  const owner = { kind: 'development', id: developmentId } as const;

  switch (tab) {
    case 'detalles': {
      const features = await Promise.all(
        (['service', 'amenity'] as const).map((kind) =>
          properties.listFeatures.execute(
            // En orden alfabético (#268).
            { kind, state: 'active', pageSize: FEATURES_PAGE, sort: 'name' },
            actor,
          ),
        ),
      );
      return (
        <DevelopmentSections
          detail={detail}
          canEdit={permissions.edit}
          catalog={features.flatMap((page) => (page.isOk() ? page.value.items : []))}
          catalogTruncated={features.some(
            (page) => page.isOk() && page.value.total > page.value.items.length,
          )}
        />
      );
    }
    case 'unidades': {
      const { value } = parseListParams(ListPanelPropertiesQuerySchema, {
        ...query,
        developmentId,
      });
      const [page, configuration] = await Promise.all([
        properties.listPanelProperties.execute(value, actor),
        properties.getPropertyConfiguration.execute(actor),
      ]);
      if (page.isErr()) {
        return (
          <Card className="gap-0 overflow-hidden p-0">
            <DataTableError message={messageForError(page.error, PROPERTY_LIST_ERROR_MESSAGES)} />
          </Card>
        );
      }
      const enabledTypes: readonly PropertyType[] = configuration.isOk()
        ? configuration.value.types
            .filter((type) => type.isEnabled)
            .map((type) => type.propertyType)
        : [];
      return (
        <Card className="gap-0 overflow-hidden p-0">
          <UnitsGrid
            developmentId={developmentId}
            page={page.value}
            sort={value.sort}
            canAdd={permissions.addUnits}
            canExport={actor.can('properties:export') || actor.can('properties:export-bulk')}
            enabledTypes={enabledTypes}
          />
        </Card>
      );
    }
    case 'multimedia': {
      const gallery = await properties.listMedia.execute({ owner, pageSize: GALLERY_PAGE }, actor);
      if (gallery.isErr()) {
        return (
          <Card className="gap-0 overflow-hidden p-0">
            <DataTableError message={messageForError(gallery.error, MEDIA_LIST_ERROR_MESSAGES)} />
          </Card>
        );
      }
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
      if (page.isErr()) {
        return (
          <Card className="gap-0 overflow-hidden p-0">
            <DataTableError message={messageForError(page.error, MEDIA_LIST_ERROR_MESSAGES)} />
          </Card>
        );
      }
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
    case 'derivacion':
      return <DevelopmentChancesSection detail={detail} canEdit={permissions.edit} />;
    case 'difusion': {
      const { portals } = getContainer();
      if (!portals || !showsPortals(actor)) {
        return (
          <Card className="gap-0 overflow-hidden p-0">
            <DataTableError
              message={messageForError({ type: 'Forbidden' }, PROPERTY_LISTINGS_ERROR_MESSAGES)}
            />
          </Card>
        );
      }
      const listings = await portals.getDevelopmentListings.execute({ developmentId }, actor);
      if (listings.isErr()) {
        return (
          <Card className="gap-0 overflow-hidden p-0">
            <DataTableError
              message={messageForError(listings.error, PROPERTY_LISTINGS_ERROR_MESSAGES)}
            />
          </Card>
        );
      }
      // Los planes (y sus créditos) de los portales que los piden, leídos del portal en el momento.
      // Los planes y las visitas de cada aviso, leídos de los portales en el momento.
      const [plans, stats] = await Promise.all([
        loadPortalCredits(listings.value.portals.filter((p) => p.choosesPlan).map((p) => p.portal)),
        loadListingStats(listings.value.listings),
      ]);
      const isMarketing = detail.status === 'marketing' && detail.deletedAt === undefined;
      return (
        <div className="flex flex-col gap-5">
          <DevelopmentWebCard
            developmentId={developmentId}
            name={detail.name}
            slug={detail.slug}
            siteUrl={getEnv().PUBLIC_SITE_URL}
            isMarketing={isMarketing}
            featured={detail.featured}
            canEdit={permissions.edit}
            canFeature={permissions.feature}
          />
          <DevelopmentListings
            developmentId={developmentId}
            publishableUnits={detail.availableUnitCount}
            isMarketing={isMarketing}
            view={{
              ...listings.value,
              canPublish: listings.value.canPublish && detail.deletedAt === undefined,
            }}
            plans={plans}
            stats={stats}
          />
        </div>
      );
    }
    case 'historial': {
      if (!permissions.history) {
        return (
          <Card className="gap-0 overflow-hidden p-0">
            <DataTableError
              message={messageForError({ type: 'Forbidden' }, DEVELOPMENT_READ_ERROR_MESSAGES)}
            />
          </Card>
        );
      }
      const { value } = parseListParams(ListDevelopmentHistoryQuerySchema, {
        ...query,
        developmentId,
      });
      const page = await properties.listDevelopmentHistory.execute(value, actor);
      if (page.isErr()) {
        return (
          <Card className="gap-0 overflow-hidden p-0">
            <DataTableError
              message={messageForError(page.error, DEVELOPMENT_READ_ERROR_MESSAGES)}
            />
          </Card>
        );
      }
      return (
        <Card className="gap-0 overflow-hidden p-0">
          <DevelopmentHistoryGrid
            page={page.value}
            category={value.category}
            from={value.from}
            to={value.to}
          />
        </Card>
      );
    }
  }
}
