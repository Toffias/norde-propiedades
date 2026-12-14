import type {
  RemoteListingOfOtherAccountError,
  ListingOperation,
  PortalId,
  PortalListingCatalog,
  PortalNotConfiguredError,
  PortalSyncError,
  PortalUnavailableError,
  RemoteDevelopment,
  RemoteListing,
} from '@norde/core/portals';
import { err, ok, type PageSlice, type Result } from '@norde/core/shared';
import { z } from 'zod';

import {
  BulkItemsSchema,
  ML_BULK_ITEM_LIMIT,
  ML_BULK_ITEMS_PATH,
  bulkItemsPath,
} from './mercadolibre-bulk-items';
import { listingTypeOf, operationOfCategory, sellerReference } from './mercadolibre-listing';
import {
  MercadoLibreReads,
  type MercadoLibreReadError,
  type MercadoLibreReadsOptions,
} from './mercadolibre-reads';

export type MercadoLibreListingCatalogOptions = MercadoLibreReadsOptions;

type CatalogError = PortalNotConfiguredError | PortalUnavailableError;

/** Los estados de un aviso que todavía se puede tomar: Tokko pausa los de las reservadas. */
const LINKABLE_STATUSES: ReadonlySet<string> = new Set(['active', 'paused']);
const NO_DEVELOPMENTS =
  'MercadoLibre todavía no vincula emprendimientos: sus unidades se vinculan una por una, como propiedades.';

const SearchSchema = z.object({
  results: z.array(z.string()),
  paging: z.object({ total: z.number().int().nonnegative() }).loose(),
  scroll_id: z.string().nullish(),
});

/** Avisos por pedido a `/items/search` (el máximo de MercadoLibre). */
const SEARCH_PAGE = 100;
/**
 * Hasta dónde llega la búsqueda con `offset`: más allá, MercadoLibre pide `search_type=scan` y
 * recorrer con `scroll_id` (guía "Ítems y búsquedas").
 */
const SEARCH_OFFSET_LIMIT = 1000;
/**
 * Cuántos avisos por estado se revisan al buscar duplicados antes de publicar, sin pasar a `scan`:
 * la cuenta de Norde tiene unos 160 activos. Con más, la revisión no sería completa y es un error.
 */
const REFERENCE_MAX_LISTINGS = SEARCH_OFFSET_LIMIT;

/** Se listan primero los activos y después los pausados (Tokko pausa los de las reservadas). */
const LISTED_STATUSES = ['active', 'paused'] as const;
type ListedStatus = (typeof LISTED_STATUSES)[number];

const ItemSchema = z
  .object({
    id: z.string(),
    title: z.string().nullish(),
    status: z.string(),
    seller_id: z.union([z.number(), z.string()]).transform(String).nullish(),
    category_id: z.string().nullish(),
    listing_type_id: z.string().nullish(),
    permalink: z.string().nullish(),
    seller_custom_field: z.string().nullish(),
    attributes: z
      .array(z.object({ id: z.string(), value_name: z.string().nullish() }).loose())
      .nullish(),
    location: z
      .object({
        neighborhood: z.object({ name: z.string().nullish() }).loose().nullish(),
        city: z.object({ name: z.string().nullish() }).loose().nullish(),
      })
      .loose()
      .nullish(),
  })
  .loose();
type Item = z.infer<typeof ItemSchema>;

/** El tipo de aviso de MercadoLibre en Norde: plata es simple, oro de cualquier tipo es destacado. */
/** La operación por el atributo `OPERATION` ("Venta", "Alquiler", "Alquiler temporario"). */
function operationOf(item: Item): ListingOperation | undefined {
  const value = item.attributes?.find((a) => a.id === 'OPERATION')?.value_name?.toLowerCase();
  if (value?.includes('temporal') === true || value?.includes('temporario') === true)
    return 'temporary_rent';
  if (value?.includes('alquiler') === true) return 'rent';
  if (value?.includes('venta') === true) return 'sale';
  return item.category_id ? operationOfCategory(item.category_id) : undefined;
}

/**
 * La clave con la que Tokko cargó la propiedad (`sellerReference`). Una unidad viene
 * con el código del emprendimiento adelante (`NBU70377 AP7794303`): queda el de la unidad.
 */
function referenceOf(item: Item): string | undefined {
  return sellerReference(item)?.split(/\s+/).at(-1);
}

/**
 * Las claves con las que se puede haber cargado el aviso, en mayúsculas: el atributo
 * `PROPERTY_CODE`, el `seller_custom_field` y el atributo `SELLER_SKU`, cada una con su último
 * tramo (las unidades de Tokko llevan adelante el código del emprendimiento).
 */
function referencesOf(item: Item): string[] {
  const attribute = (id: string) => item.attributes?.find((a) => a.id === id)?.value_name;
  return [attribute('PROPERTY_CODE'), item.seller_custom_field, attribute('SELLER_SKU')].flatMap(
    (value) => {
      const trimmed = value?.trim().toUpperCase();
      if (trimmed === undefined || trimmed === '') return [];
      const last = trimmed.split(/\s+/).at(-1);
      return last === undefined || last === trimmed ? [trimmed] : [trimmed, last];
    },
  );
}

function titleOf(item: Item): string {
  const title = item.title?.trim();
  return title === undefined || title === '' ? `Aviso ${item.id}` : title;
}

function toRemote(item: Item): RemoteListing {
  const location = [item.location?.neighborhood?.name, item.location?.city?.name]
    .filter((part): part is string => typeof part === 'string' && part.trim() !== '')
    .join(', ');
  return {
    remoteId: item.id,
    // El ID del aviso es el código con que lo maneja Norde (el `externalId` de la publicación).
    code: item.id,
    reference: referenceOf(item),
    title: titleOf(item),
    operation: operationOf(item),
    listingType: listingTypeOf(item.listing_type_id),
    // El plan es el tipo de aviso de ML, como está (`silver`, `gold`, `gold_premium`, o el
    // `gold_special` de Tokko): así no se cambia hasta que se elija otro (ADR 0062).
    plan: item.listing_type_id ?? undefined,
    location: location === '' ? undefined : location,
    permalink: item.permalink ?? undefined,
    // Tokko publica las unidades sueltas: cada aviso es de una propiedad.
    isDevelopment: false,
    paused: item.status === 'paused',
  };
}

/**
 * Los avisos que la cuenta de MercadoLibre tiene online, para vincular los que publicó Tokko sin
 * republicarlos (ADR 0033). Lista los activos y después los pausados de la cuenta
 * (`/users/{id}/items/search`, con `scan` pasados los 1000) y lee cada
 * página con el multiget de items. Vincular no cambia nada en MercadoLibre: el aviso ya tiene su ID,
 * que pasa a ser el de la publicación.
 */
export class MercadoLibreListingCatalog implements PortalListingCatalog {
  readonly #api: MercadoLibreReads;

  constructor(options: MercadoLibreListingCatalogOptions) {
    this.#api = new MercadoLibreReads(options);
  }

  async online(input: {
    readonly portal: PortalId;
    readonly externalAccountId: string;
    readonly offset: number;
    readonly limit: number;
    readonly remoteId?: string;
  }): Promise<Result<PageSlice<RemoteListing>, CatalogError | RemoteListingOfOtherAccountError>> {
    const { portal, externalAccountId } = input;
    if (input.remoteId !== undefined) {
      const found = await this.#one(portal, input.remoteId);
      if (found.isErr()) return err(found.error);
      // De otra cuenta: ML no lo deja leer (403) o lo lee con otro vendedor (#321).
      if (
        found.value === 'forbidden' ||
        (found.value && found.value.seller_id !== externalAccountId)
      ) {
        return err({ type: 'RemoteListingOfOtherAccount' });
      }
      // Solo un aviso que todavía se pueda tomar.
      const own = found.value && LINKABLE_STATUSES.has(found.value.status) ? [found.value] : [];
      return ok({ items: own.map(toRemote), total: own.length });
    }

    // La página corre sobre los activos y sigue en los pausados: los pausados empiezan donde
    // terminan los activos.
    const ids: string[] = [];
    let total = 0;
    let offset = input.offset;
    for (const status of LISTED_STATUSES) {
      const missing = input.limit - ids.length;
      const found = await this.#search(portal, externalAccountId, status, offset, missing);
      if (found.isErr()) return err(found.error);
      ids.push(...found.value.ids);
      total += found.value.total;
      offset = Math.max(0, offset - found.value.total);
    }
    const items = await this.#items(portal, ids);
    if (items.isErr()) return err(items.error);
    return ok({ items: items.value.map(toRemote), total });
  }

  /**
   * Los IDs de los avisos de la cuenta en un estado, de `offset` a `offset + limit`, y cuántos hay.
   * Con `limit` 0 solo cuenta. Pasados los 1000, MercadoLibre no acepta `offset`: se recorre con
   * `search_type=scan` hasta llegar (pocas cuentas tienen tantos avisos).
   */
  async #search(
    portal: PortalId,
    account: string,
    status: ListedStatus,
    offset: number,
    limit: number,
  ): Promise<Result<{ readonly ids: string[]; readonly total: number }, CatalogError>> {
    const path = `/users/${encodeURIComponent(account)}/items/search`;
    const read = async (query: Record<string, string>) => {
      const params = new URLSearchParams({ status, ...query });
      const response = await this.#api.get(portal, `${path}?${params.toString()}`);
      if (response.isErr()) return err(catalogError(response.error));
      const parsed = SearchSchema.safeParse(response.value);
      if (!parsed.success) {
        this.#api.unexpected(portal, path);
        return err({ type: 'PortalUnavailable' as const });
      }
      return ok(parsed.data);
    };

    if (offset + limit <= SEARCH_OFFSET_LIMIT) {
      // Con `limit` 0 ML igual informa el total: se pide uno.
      const page = await read({ offset: String(offset), limit: String(Math.max(limit, 1)) });
      if (page.isErr()) return err(page.error);
      return ok({ ids: limit === 0 ? [] : page.value.results, total: page.value.paging.total });
    }

    const ids: string[] = [];
    let seen = 0;
    let total: number;
    let scrollId: string | undefined;
    do {
      const page = await read({
        search_type: 'scan',
        limit: String(SEARCH_PAGE),
        ...(scrollId === undefined ? {} : { scroll_id: scrollId }),
      });
      if (page.isErr()) return err(page.error);
      total = page.value.paging.total;
      for (const id of page.value.results) {
        if (seen >= offset && ids.length < limit) ids.push(id);
        seen += 1;
      }
      scrollId = page.value.scroll_id ?? undefined;
      if (page.value.results.length === 0) break;
    } while (scrollId !== undefined && ids.length < limit && seen < total);
    return ok({ ids, total });
  }

  /**
   * Los avisos activos y pausados de la cuenta con la clave `reference` (#199). MercadoLibre no
   * busca por el atributo `PROPERTY_CODE`, que es donde Tokko carga el código (deja vacío el
   * `seller_custom_field`): se recorre la cuenta de a {@link SEARCH_PAGE} IDs y se leen en lotes
   * con el multiget, unos pocos pedidos por alta. Una lectura incompleta es un error, no "ninguno":
   * un aviso que no se pudo leer puede ser justo el duplicado.
   */
  async onlineByReference(input: {
    readonly portal: PortalId;
    readonly externalAccountId: string;
    readonly reference: string;
    readonly retryListingId?: string;
  }): Promise<Result<readonly RemoteListing[], CatalogError>> {
    const { portal, externalAccountId } = input;
    const wanted = input.reference.trim().toUpperCase();
    if (wanted === '') return ok([]);

    const ids: string[] = [];
    for (const status of LISTED_STATUSES) {
      const seen = new Set<string>();
      let total: number | undefined;
      do {
        const page = await this.#search(portal, externalAccountId, status, seen.size, SEARCH_PAGE);
        if (page.isErr()) return err(page.error);
        total ??= page.value.total;
        // Si cambia el total, se repite un ID o falta una página, puede faltar justo el duplicado.
        const expected = seen.size + page.value.ids.length;
        for (const id of page.value.ids) seen.add(id);
        if (
          total > REFERENCE_MAX_LISTINGS ||
          total !== page.value.total ||
          seen.size !== expected ||
          seen.size > total ||
          (seen.size < total && page.value.ids.length === 0)
        ) {
          return err({ type: 'PortalUnavailable' });
        }
      } while (seen.size < total);
      ids.push(...seen);
    }

    const items = await this.#itemsStrict(portal, [...new Set(ids)]);
    if (items.isErr()) return err(items.error);
    return ok(
      items.value.flatMap((item) => {
        if (item.seller_id !== externalAccountId || !LINKABLE_STATUSES.has(item.status)) return [];
        // Solo el campo propio exacto confirma el intento. PROPERTY_CODE también lo usa Tokko.
        if (
          input.retryListingId !== undefined &&
          item.seller_custom_field === input.retryListingId
        ) {
          return [{ ...toRemote(item), matchesAttempt: true }];
        }
        return referencesOf(item).includes(wanted) ? [toRemote(item)] : [];
      }),
    );
  }

  /** En MercadoLibre el aviso ya tiene su ID: vincular no le cambia nada. */
  link(input: {
    readonly portal: PortalId;
    readonly externalAccountId: string;
    readonly remoteId: string;
    readonly listingId: string;
  }): Promise<
    Result<{ readonly externalId: string; readonly permalink: string | undefined }, PortalSyncError>
  > {
    return Promise.resolve(ok({ externalId: input.remoteId, permalink: undefined }));
  }

  onlineDevelopments(): Promise<Result<PageSlice<RemoteDevelopment>, CatalogError>> {
    return Promise.resolve(ok({ items: [], total: 0 }));
  }

  linkDevelopment(): Promise<
    Result<
      {
        readonly externalId: string;
        readonly permalink: string | undefined;
        readonly linkedUnits: number;
      },
      PortalSyncError
    >
  > {
    return Promise.resolve(err({ type: 'PortalRejected', reason: NO_DEVELOPMENTS }));
  }

  /**
   * Como {@link #items}, pero sin tolerar huecos: un aviso que ya no existe (404) no está, y
   * cualquier otra respuesta, o un ID que el multiget no devolvió, es una lectura incompleta.
   */
  async #itemsStrict(
    portal: PortalId,
    ids: readonly string[],
  ): Promise<Result<Item[], CatalogError>> {
    const items: Item[] = [];
    for (let i = 0; i < ids.length; i += ML_BULK_ITEM_LIMIT) {
      const batch = ids.slice(i, i + ML_BULK_ITEM_LIMIT);
      const read = await this.#api.get(portal, bulkItemsPath(batch));
      if (read.isErr()) return err(catalogError(read.error));
      const parsed = BulkItemsSchema.safeParse(read.value);
      if (!parsed.success) {
        this.#api.unexpected(portal, ML_BULK_ITEMS_PATH);
        return err({ type: 'PortalUnavailable' });
      }
      const byId = new Map(parsed.data.map((entry) => [entry.id, entry]));
      for (const id of batch) {
        const entry = byId.get(id);
        if (entry?.status_code === 404) continue;
        const item = entry?.status_code === 200 ? ItemSchema.safeParse(entry.body) : undefined;
        if (!item?.success || item.data.id !== id) {
          this.#api.unexpected(portal, ML_BULK_ITEMS_PATH);
          return err({ type: 'PortalUnavailable' });
        }
        items.push(item.data);
      }
    }
    return ok(items);
  }

  /** Un aviso por su ID: `undefined` si no existe, `forbidden` si ML no lo deja leer (otra cuenta). */
  async #one(
    portal: PortalId,
    id: string,
  ): Promise<Result<Item | 'forbidden' | undefined, CatalogError>> {
    const read = await this.#api.get(portal, bulkItemsPath([id]));
    if (read.isErr()) return err(catalogError(read.error));
    const parsed = BulkItemsSchema.safeParse(read.value);
    if (!parsed.success) {
      this.#api.unexpected(portal, ML_BULK_ITEMS_PATH);
      return err({ type: 'PortalUnavailable' });
    }
    const entry = parsed.data.find((e) => e.id === id);
    if (entry?.status_code === 403) return ok('forbidden');
    if (entry?.status_code !== 200) return ok(undefined);
    const item = ItemSchema.safeParse(entry.body);
    return ok(item.success && item.data.id === id ? item.data : undefined);
  }

  /** Los avisos con esos IDs, en el orden pedido. Los que ML no encuentra no están. */
  async #items(portal: PortalId, ids: readonly string[]): Promise<Result<Item[], CatalogError>> {
    const items: Item[] = [];
    for (let i = 0; i < ids.length; i += ML_BULK_ITEM_LIMIT) {
      const batch = ids.slice(i, i + ML_BULK_ITEM_LIMIT);
      const read = await this.#api.get(portal, bulkItemsPath(batch));
      if (read.isErr()) return err(catalogError(read.error));
      const parsed = BulkItemsSchema.safeParse(read.value);
      if (!parsed.success) {
        this.#api.unexpected(portal, ML_BULK_ITEMS_PATH);
        return err({ type: 'PortalUnavailable' });
      }
      const byId = new Map(parsed.data.map((entry) => [entry.id, entry]));
      for (const id of batch) {
        const entry = byId.get(id);
        if (entry?.status_code !== 200) continue;
        const item = ItemSchema.safeParse(entry.body);
        if (item.success && item.data.id === id) items.push(item.data);
      }
    }
    return ok(items);
  }
}

/** Sin credenciales, para leer los avisos es "el portal no está configurado": hay que reconectar. */
function catalogError(error: MercadoLibreReadError): CatalogError {
  return error.type === 'PortalCredentialsMissing' ? { type: 'PortalNotConfigured' } : error;
}
