import 'server-only';

import { unstable_cache } from 'next/cache';

import { getContainer } from '../../container';
import {
  DEVELOPMENTS_CACHE_TAG,
  PROPERTIES_CACHE_TAG,
  PROPERTIES_REVALIDATE_SECONDS,
} from '../properties/cache';
import type { ListingPage } from '../properties/queries';
import { toListingCard, type ListingImage } from '../properties/view';
import type { ConstructionStatusValue } from '@norde/core/properties/contracts';

import {
  CONSTRUCTION_STATUS_OPTIONS,
  toDevelopmentSearchInput,
  type DevelopmentFilters,
} from './listing-filters';
import {
  toDevelopmentCard,
  toDevelopmentDetail,
  toFeaturedDevelopment,
  type DevelopmentCard,
  type DevelopmentDetailView,
  type FeaturedDevelopmentView,
} from './view';

// Lecturas de emprendimientos para las páginas, con caché (ADR 0011 y 0023). Devuelven vistas ya
// formateadas. Se invalidan con `developments` (cambió un emprendimiento) y con `properties`
// (cambió una unidad: el conteo, el "desde" y la grilla de unidades dependen de ellas).

const CACHE_OPTIONS = {
  tags: [DEVELOPMENTS_CACHE_TAG, PROPERTIES_CACHE_TAG],
  revalidate: PROPERTIES_REVALIDATE_SECONDS,
};

/** Unidades por página en la ficha. */
export const UNITS_PAGE_SIZE = 12;

export interface DevelopmentListPage {
  readonly items: readonly DevelopmentCard[];
  readonly total: number;
  readonly page: number;
  readonly totalPages: number;
}

async function search(filters: DevelopmentFilters, pageSize: number): Promise<DevelopmentListPage> {
  const result = await getContainer().developments.search(
    toDevelopmentSearchInput(filters, pageSize),
  );
  // Los filtros llegan validados por `parseDevelopmentFilters`: un error acá es un bug.
  if (result.isErr()) throw new Error(`Development search failed: ${result.error.type}`);
  const { items, total, page } = result.value;
  return {
    items: items.map(toDevelopmentCard),
    total,
    page,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

/** Una página del listado con los filtros de la URL. */
export const searchDevelopments = unstable_cache(search, ['developments:search'], CACHE_OPTIONS);

export type DevelopmentLookup =
  | { readonly kind: 'listed'; readonly development: DevelopmentDetailView }
  /** Existe pero no se ofrece (cargando información o en la papelera). */
  | { readonly kind: 'not_listed' }
  | { readonly kind: 'not_found' };

/** La ficha por su slug. */
export const findDevelopment = unstable_cache(
  async (slug: string): Promise<DevelopmentLookup> => {
    const result = await getContainer().developments.detail({ slug });
    if (result.isOk()) {
      return { kind: 'listed', development: toDevelopmentDetail(result.value) };
    }
    switch (result.error.type) {
      case 'DevelopmentNotListed':
        return { kind: 'not_listed' };
      case 'DevelopmentNotFound':
        return { kind: 'not_found' };
      case 'Forbidden':
        throw new Error('The web actor cannot read developments');
    }
  },
  ['developments:detail'],
  CACHE_OPTIONS,
);

/** El destacado de la ventana de bienvenida, o `null` si no hay ninguno que se ofrezca. */
export const featuredDevelopment = unstable_cache(
  async (): Promise<FeaturedDevelopmentView | null> => {
    const result = await getContainer().developments.featured();
    if (result.isOk()) return toFeaturedDevelopment(result.value);
    switch (result.error.type) {
      case 'NoFeaturedDevelopment':
        return null;
      case 'Forbidden':
        throw new Error('The web actor cannot read developments');
    }
  },
  ['developments:featured'],
  CACHE_OPTIONS,
);

/**
 * Los candidatos a la portada de la landing cuando no hay destacado: el próximo a entregarse en
 * construcción, después en pozo y, si no, el más reciente.
 */
const HERO_FALLBACKS: readonly DevelopmentFilters[] = [
  { constructionStatus: 'under_construction', sort: 'delivery_asc', page: 1 },
  { constructionStatus: 'pre_sale', sort: 'delivery_asc', page: 1 },
  { sort: 'newest', page: 1 },
];

/** La portada de `/emprendimientos`: el destacado del panel o, sin él, el de `HERO_FALLBACKS`. */
export const developmentsLandingHero = unstable_cache(
  async (): Promise<FeaturedDevelopmentView | null> => {
    const featured = await featuredDevelopment();
    if (featured) return featured;
    for (const filters of HERO_FALLBACKS) {
      const first = (await search(filters, 1)).items[0];
      if (!first) continue;
      const result = await getContainer().developments.detail({ slug: first.slug });
      if (result.isOk()) return toFeaturedDevelopment(result.value);
    }
    return null;
  },
  ['developments:landing-hero'],
  CACHE_OPTIONS,
);

export interface DevelopmentsLandingStats {
  /** Emprendimientos que se comercializan. */
  readonly total: number;
  /** Barrios con al menos uno. */
  readonly neighborhoods: number;
  readonly byStatus: Readonly<Record<ConstructionStatusValue, number>>;
}

/** Las cifras de la landing: cuenta con páginas de un elemento, nunca trae listas enteras. */
export const developmentsLandingStats = unstable_cache(
  async (): Promise<DevelopmentsLandingStats> => {
    const [all, locations, ...statuses] = await Promise.all([
      search({ sort: 'newest', page: 1 }, 1),
      getContainer().developments.locations({ page: 1, pageSize: 1 }),
      ...CONSTRUCTION_STATUS_OPTIONS.map((option) =>
        search({ constructionStatus: option.value, sort: 'newest', page: 1 }, 1),
      ),
    ]);
    if (locations.isErr()) {
      throw new Error(`Development locations failed: ${locations.error.type}`);
    }
    const countOf = (status: ConstructionStatusValue): number =>
      statuses[CONSTRUCTION_STATUS_OPTIONS.findIndex((o) => o.value === status)]?.total ?? 0;
    return {
      total: all.total,
      neighborhoods: locations.value.total,
      byStatus: {
        pre_sale: countOf('pre_sale'),
        under_construction: countOf('under_construction'),
        finished: countOf('finished'),
      },
    };
  },
  ['developments:landing-stats'],
  CACHE_OPTIONS,
);

/** Una página de las unidades publicadas de un emprendimiento, de la más barata a la más cara. */
export const developmentUnits = unstable_cache(
  async (developmentId: string, page: number): Promise<ListingPage> => {
    const result = await getContainer().properties.search({
      developmentId,
      sort: 'price_asc',
      page,
      pageSize: UNITS_PAGE_SIZE,
    });
    if (result.isErr()) throw new Error(`Development units search failed: ${result.error.type}`);
    const { items, total } = result.value;
    return {
      items: items.map(toListingCard),
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / UNITS_PAGE_SIZE)),
    };
  },
  ['developments:units'],
  CACHE_OPTIONS,
);

/** Tope del sitemap: 20 × 24 = 480 emprendimientos, muy por encima de la cartera. */
const SITEMAP_MAX_PAGES = 20;
const SITEMAP_PAGE_SIZE = 24;

/** Los slugs publicados, para el sitemap. Pagina contra el core: nunca pide una lista sin límite. */
export const developmentSlugs = unstable_cache(
  async (): Promise<readonly string[]> => {
    const slugs: string[] = [];
    for (let page = 1; page <= SITEMAP_MAX_PAGES; page++) {
      const result = await search({ sort: 'newest', page }, SITEMAP_PAGE_SIZE);
      slugs.push(...result.items.map((item) => item.slug));
      if (page >= result.totalPages) break;
    }
    return slugs;
  },
  ['developments:slugs'],
  CACHE_OPTIONS,
);

/** Barrios de la sección "Elegí tu barrio" de la landing: los que más emprendimientos tienen. */
const SHOWCASE_MAX_NEIGHBORHOODS = 8;

export interface NeighborhoodShowcaseItem {
  readonly locationId: string;
  readonly name: string;
  readonly developmentCount: number;
  /** La portada del emprendimiento más reciente del barrio (la de Payload la reemplaza). */
  readonly cover: ListingImage | null;
}

/**
 * Los barrios con emprendimientos publicados, del que más tiene al que menos, con la foto del
 * emprendimiento más reciente de cada uno.
 */
export const developmentNeighborhoods = unstable_cache(
  async (): Promise<readonly NeighborhoodShowcaseItem[]> => {
    const result = await getContainer().developments.locations({
      page: 1,
      pageSize: SHOWCASE_MAX_NEIGHBORHOODS,
    });
    if (result.isErr()) throw new Error(`Development locations failed: ${result.error.type}`);
    return Promise.all(
      result.value.items.map(async (location): Promise<NeighborhoodShowcaseItem> => {
        const latest = await search({ locationId: location.id, sort: 'newest', page: 1 }, 1);
        return {
          locationId: location.id,
          name: location.name,
          developmentCount: location.developmentCount,
          cover: latest.items[0]?.cover ?? null,
        };
      }),
    );
  },
  ['developments:neighborhoods'],
  CACHE_OPTIONS,
);

/** El nombre de la ubicación elegida en el listado, o `undefined` si ya no está en el catálogo. */
export async function developmentLocationName(locationId: string): Promise<string | undefined> {
  const result = await getContainer().properties.locations({ ids: [locationId], pageSize: 1 });
  if (result.isErr()) throw new Error(`Public locations failed: ${result.error.type}`);
  return result.value.items[0]?.name;
}
