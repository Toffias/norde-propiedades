import type {
  PortalId,
  PortalItemDiagnosis,
  PortalListingDiagnosis,
  PortalListingDiagnosticsReader,
} from '@norde/core/portals';
import { err, ok, type Result } from '@norde/core/shared';
import { z } from 'zod';

import {
  MercadoLibreReads,
  type MercadoLibreReadError as ReadError,
  type MercadoLibreReadsOptions,
} from './mercadolibre-reads';

/**
 * Los campos del ítem que explican su estado y cómo lo ve MercadoLibre. Lista blanca: no entran el
 * contacto del vendedor (`seller_contact`), la ubicación exacta ni las descripciones.
 */
const ITEM_FIELDS = [
  'id',
  'site_id',
  'seller_id',
  'category_id',
  'domain_id',
  'title',
  'status',
  'sub_status',
  'tags',
  'listing_type_id',
  'buying_mode',
  'condition',
  'channels',
  'catalog_listing',
  'official_store_id',
  'seller_custom_field',
  'parent_item_id',
  'automatic_relist',
  'health',
  'warnings',
  'price',
  'currency_id',
  'date_created',
  'start_time',
  'stop_time',
  'end_time',
  'expiration_time',
  'last_updated',
] as const;

const ItemSchema = z
  .object({
    id: z.string(),
    attributes: z
      .array(z.object({ id: z.string(), value_name: z.string().nullish() }).loose())
      .nullish(),
    pictures: z
      .array(
        z
          .object({
            id: z.string().nullish(),
            size: z.string().nullish(),
            max_size: z.string().nullish(),
          })
          .loose(),
      )
      .nullish(),
  })
  .loose();

/**
 * Diagnóstico de soporte de avisos de MercadoLibre (solo lectura): el ítem con sus campos de
 * estado, sus atributos y sus fotos (tamaños), su última moderación y los paquetes de la cuenta,
 * activos y vencidos. Sirve para comparar un aviso que ML cierra con uno que sigue activo.
 */
export class MercadoLibreListingDiagnostics implements PortalListingDiagnosticsReader {
  readonly #api: MercadoLibreReads;

  constructor(options: MercadoLibreReadsOptions) {
    this.#api = new MercadoLibreReads(options);
  }

  async diagnose(input: {
    readonly portal: PortalId;
    readonly externalAccountId: string;
    readonly externalIds: readonly string[];
  }): Promise<Result<PortalListingDiagnosis, ReadError>> {
    const { portal, externalAccountId, externalIds } = input;
    const items: PortalItemDiagnosis[] = [];
    for (const externalId of externalIds) {
      const item = await this.#item(portal, externalId);
      if (item.isErr()) return err(item.error);
      items.push(item.value);
    }
    const path = `/users/${encodeURIComponent(externalAccountId)}/classifieds_promotion_packs`;
    const packages = await this.#api.get(portal, `${path}?package_content=ALL`);
    if (packages.isErr()) return err(packages.error);
    return ok({ items, packages: packages.value });
  }

  async #item(
    portal: PortalId,
    externalId: string,
  ): Promise<Result<PortalItemDiagnosis, ReadError>> {
    const id = encodeURIComponent(externalId);
    const read = await this.#api.get(portal, `/items/${id}`, { notFound: true });
    if (read.isErr()) return err(read.error);
    if (read.value === undefined) {
      return ok({ externalId, found: false, item: undefined, lastModeration: undefined });
    }
    const parsed = ItemSchema.safeParse(read.value);
    if (!parsed.success) return this.#api.unexpected(portal, '/items');

    const moderation = await this.#api.get(portal, `/moderations/last_moderation/${id}-ITM`, {
      notFound: true,
    });
    if (moderation.isErr() && moderation.error.type === 'PortalCredentialsMissing') {
      return err(moderation.error);
    }
    const raw: Readonly<Record<string, unknown>> = parsed.data;
    const fields = Object.fromEntries(
      ITEM_FIELDS.filter((field) => field in raw).map((field) => [field, raw[field]]),
    );
    return ok({
      externalId,
      found: true,
      item: {
        ...fields,
        attributes: (parsed.data.attributes ?? []).map((a) => ({
          id: a.id,
          value: a.value_name ?? undefined,
        })),
        pictures: (parsed.data.pictures ?? []).map((p) => ({
          id: p.id ?? undefined,
          size: p.size ?? undefined,
          maxSize: p.max_size ?? undefined,
        })),
      },
      lastModeration: moderation.isOk() ? moderation.value : undefined,
    });
  }
}
