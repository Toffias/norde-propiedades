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
 * Los campos del ítem que explican su estado y cómo lo ve MercadoLibre. Lista blanca: no entran
 * los datos del contacto (`seller_contact`, solo qué campos tiene cargados), el texto de la
 * dirección ni las descripciones (solo su largo).
 */
const ITEM_FIELDS = [
  'id',
  'video_id',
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
  'available_quantity',
  'initial_quantity',
  'permalink',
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

const ContactFieldSchema = z.union([z.string(), z.number()]).nullish();

const SellerContactSchema = z
  .object({
    contact: ContactFieldSchema,
    other_info: ContactFieldSchema,
    country_code: ContactFieldSchema,
    area_code: ContactFieldSchema,
    phone: ContactFieldSchema,
    country_code2: ContactFieldSchema,
    area_code2: ContactFieldSchema,
    phone2: ContactFieldSchema,
    email: ContactFieldSchema,
    webpage: ContactFieldSchema,
  })
  .loose();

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
            quality: z.string().nullish(),
          })
          .loose(),
      )
      .nullish(),
    seller_contact: SellerContactSchema.nullish(),
  })
  .loose();

const PlaceSchema = z.object({ id: z.string().nullish(), name: z.string().nullish() }).nullish();
/** La ubicación como la guardó MercadoLibre. De la dirección solo importa si está. */
const LocationSchema = z
  .object({
    address_line: z.string().nullish(),
    zip_code: z.string().nullish(),
    neighborhood: PlaceSchema,
    city: PlaceSchema,
    state: PlaceSchema,
    country: PlaceSchema,
    latitude: z.number().nullish(),
    longitude: z.number().nullish(),
  })
  .loose();

/**
 * Cómo ubicó MercadoLibre el aviso: los niveles con su ID y su nombre, las coordenadas, y si tiene
 * dirección y código postal (sin el texto de la dirección).
 */
function locationDetails(raw: unknown) {
  const parsed = LocationSchema.safeParse(raw);
  if (!parsed.success) return undefined;
  const { address_line, zip_code, neighborhood, city, state, country, latitude, longitude } =
    parsed.data;
  const filled = (value: string | null | undefined) =>
    value !== null && value !== undefined && value.trim() !== '';
  return {
    has_address_line: filled(address_line),
    has_zip_code: filled(zip_code),
    neighborhood,
    city,
    state,
    country,
    latitude,
    longitude,
  };
}

function trimmedText(value: string | number | null | undefined): string | undefined {
  if (typeof value === 'number') return String(value);
  const text = value?.trim();
  return text === undefined || text === '' ? undefined : text;
}

function nonEmpty(value: string | number | null | undefined): boolean {
  return trimmedText(value) !== undefined;
}

/** Qué campos de `seller_contact` tiene cargados el aviso, sin exponer teléfonos, mail ni nombre. */
function contactShape(contact: z.infer<typeof SellerContactSchema> | null | undefined) {
  if (contact === undefined || contact === null) return undefined;
  return {
    hasContact: nonEmpty(contact.contact),
    hasOtherInfo: nonEmpty(contact.other_info),
    countryCode: trimmedText(contact.country_code),
    hasAreaCode: nonEmpty(contact.area_code),
    hasPhone: nonEmpty(contact.phone),
    countryCode2: trimmedText(contact.country_code2),
    hasAreaCode2: nonEmpty(contact.area_code2),
    hasPhone2: nonEmpty(contact.phone2),
    hasEmail: nonEmpty(contact.email),
    hasWebpage: nonEmpty(contact.webpage),
  };
}

const DescriptionSchema = z.object({ plain_text: z.string().nullish() }).loose();
const ReferenceSearchSchema = z.object({
  results: z.array(z.string().regex(/^ML[A-Z]\d+$/)),
  paging: z.object({ total: z.number().int().nonnegative() }).optional(),
});

const SECONDARY_PICTURE_BATCH_SIZE = 4;

/**
 * Lo que dice `/users/me` sobre si la cuenta puede publicar. Lista blanca: no entran nombre, mail,
 * teléfono, documento ni dirección.
 */
const AccountSchema = z
  .object({
    user_type: z.string().nullish(),
    tags: z.array(z.string()).nullish(),
    site_id: z.string().nullish(),
    seller_experience: z.string().nullish(),
    status: z
      .object({
        site_status: z.string().nullish(),
        required_action: z.string().nullish(),
        confirmed_email: z.boolean().nullish(),
        list: z.unknown().optional(),
        sell: z.unknown().optional(),
        billing: z.unknown().optional(),
      })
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
    readonly includeSecondaryPictures?: boolean;
    readonly includeReferenceMatches?: boolean;
  }): Promise<Result<PortalListingDiagnosis, ReadError>> {
    const { portal, externalAccountId, externalIds } = input;
    const items: PortalItemDiagnosis[] = [];
    for (const externalId of externalIds) {
      const item = await this.#item(portal, externalId, externalAccountId, {
        cover: externalIds.length === 1,
        secondaryPictures: input.includeSecondaryPictures === true,
        referenceMatches: input.includeReferenceMatches === true,
      });
      if (item.isErr()) return err(item.error);
      items.push(item.value);
    }
    const user = encodeURIComponent(externalAccountId);
    const packages = await this.#api.probe(
      portal,
      `/users/${user}/classifieds_promotion_packs?package_content=ALL`,
    );
    return ok({
      items,
      packages: packages?.status === 200 ? packages.body : undefined,
      account: await this.#account(portal),
      accountProbes: {
        packages: { status: packages?.status },
        // Qué aplicaciones pueden actuar sobre la cuenta (otra integración puede cerrar avisos).
        applications: await this.#api.probe(portal, `/users/${user}/applications`),
        // Las Tiendas Oficiales de la cuenta: el alta tiene que mandar su `official_store_id`.
        brands: await this.#api.probe(portal, `/users/${user}/brands`),
        // Lo que MercadoLibre le avisa al vendedor: regularizaciones, bloqueos, pre avisos.
        notices: await this.#api.probe(portal, '/communications/notices?limit=20&offset=0'),
        silverQuota: await this.#api.probe(
          portal,
          `/users/${user}/classifieds_promotion_packs/silver?categoryId=MLA1459`,
        ),
      },
    });
  }

  /** El estado de la cuenta para publicar. Si no se puede leer, el diagnóstico sigue sin él. */
  async #account(portal: PortalId): Promise<Readonly<Record<string, unknown>> | undefined> {
    const read = await this.#api.get(portal, '/users/me');
    if (read.isErr()) return undefined;
    const parsed = AccountSchema.safeParse(read.value);
    if (!parsed.success) return undefined;
    const { user_type, tags, site_id, seller_experience, status } = parsed.data;
    return {
      user_type,
      tags,
      site_id,
      seller_experience,
      status:
        status === undefined || status === null
          ? undefined
          : {
              site_status: status.site_status,
              required_action: status.required_action,
              confirmed_email: status.confirmed_email,
              list: status.list,
              sell: status.sell,
              billing: status.billing,
            },
    };
  }

  /** Cuántos caracteres de descripción guardó el portal: 0 si no tiene, `undefined` si no se leyó. */
  async #descriptionLength(portal: PortalId, id: string): Promise<number | undefined> {
    const read = await this.#api.get(portal, `/items/${id}/description`, { notFound: true });
    if (read.isErr()) return undefined;
    if (read.value === undefined) return 0;
    return DescriptionSchema.safeParse(read.value).data?.plain_text?.length ?? 0;
  }

  async #item(
    portal: PortalId,
    externalId: string,
    externalAccountId: string,
    inspect: {
      readonly cover: boolean;
      readonly secondaryPictures: boolean;
      readonly referenceMatches: boolean;
    },
  ): Promise<Result<PortalItemDiagnosis, ReadError>> {
    const id = encodeURIComponent(externalId);
    const read = await this.#api.get(portal, `/items/${id}`, { notFound: true });
    if (read.isErr()) return err(read.error);
    if (read.value === undefined) {
      return ok({
        externalId,
        found: false,
        item: undefined,
        lastModeration: undefined,
        moderationRead: 'none',
        probes: {},
      });
    }
    const parsed = ItemSchema.safeParse(read.value);
    if (!parsed.success) return this.#api.unexpected(portal, '/items');

    const moderation = await this.#api.get(portal, `/moderations/last_moderation/${id}-ITM`, {
      notFound: true,
    });
    if (moderation.isErr() && moderation.error.type === 'PortalCredentialsMissing') {
      return err(moderation.error);
    }
    const descriptionLength = await this.#descriptionLength(portal, id);
    const raw: Readonly<Record<string, unknown>> = parsed.data;
    const inspectOwnedItem = inspect.cover && String(raw.seller_id) === externalAccountId;
    const fields = Object.fromEntries(
      ITEM_FIELDS.filter((field) => field in raw).map((field) => [field, raw[field]]),
    );
    return ok({
      externalId,
      found: true,
      item: {
        ...fields,
        description_length: descriptionLength,
        location: locationDetails(raw.location),
        geolocation: raw.geolocation,
        contact_shape: contactShape(parsed.data.seller_contact),
        attributes: (parsed.data.attributes ?? []).map((a) => ({
          id: a.id,
          value: a.value_name ?? undefined,
        })),
        pictures: (parsed.data.pictures ?? []).map((p) => ({
          id: p.id ?? undefined,
          size: p.size ?? undefined,
          maxSize: p.max_size ?? undefined,
          quality: p.quality ?? undefined,
        })),
      },
      lastModeration: moderation.isOk() ? moderation.value : undefined,
      moderationRead: moderation.isErr()
        ? 'failed'
        : moderation.value === undefined
          ? 'none'
          : 'found',
      probes: {
        // Un resultado vacío indica que la consulta no informó infracciones para este aviso.
        infractions: await this.#api.probe(
          portal,
          `/moderations/infractions/${encodeURIComponent(externalAccountId)}?related_item_id=${id}&language=ES`,
        ),
        availableListingTypes: await this.#api.probe(
          portal,
          `/items/${id}/available_listing_types`,
        ),
        health: await this.#api.probe(portal, `/items/${id}/health`),
        healthActions: await this.#api.probe(portal, `/items/${id}/health/actions`),
        ...(inspectOwnedItem
          ? { coverPicture: await this.#coverPicture(portal, parsed.data) }
          : {}),
        ...(inspectOwnedItem && inspect.secondaryPictures
          ? { secondaryPictures: await this.#secondaryPictures(portal, parsed.data) }
          : {}),
        ...(inspectOwnedItem && inspect.referenceMatches
          ? {
              referenceMatches: await this.#referenceMatches(
                portal,
                parsed.data,
                externalAccountId,
              ),
            }
          : {}),
      },
    });
  }

  async #coverPicture(portal: PortalId, item: z.infer<typeof ItemSchema>) {
    const pictureId = item.pictures?.[0]?.id;
    const categoryId = item.category_id;
    return pictureId && typeof categoryId === 'string'
      ? this.#picture(portal, pictureId, categoryId, 'thumbnail')
      : undefined;
  }

  /** Diagnostica las fotos secundarias en orden, con un límite de pedidos simultáneos al portal. */
  async #secondaryPictures(portal: PortalId, item: z.infer<typeof ItemSchema>) {
    const { category_id: categoryId, pictures } = item;
    if (typeof categoryId !== 'string') return undefined;
    const secondary = (pictures ?? [])
      .slice(1)
      .flatMap(({ id }, index) => (id ? [{ id, position: index + 2 }] : []));
    const diagnoses = [];
    for (let i = 0; i < secondary.length; i += SECONDARY_PICTURE_BATCH_SIZE) {
      diagnoses.push(
        ...(await Promise.all(
          secondary.slice(i, i + SECONDARY_PICTURE_BATCH_SIZE).map(async ({ id, position }) => ({
            position,
            ...(await this.#picture(portal, id, categoryId, 'other')),
          })),
        )),
      );
    }
    return diagnoses;
  }

  async #picture(
    portal: PortalId,
    pictureId: string,
    categoryId: string,
    pictureType: 'thumbnail' | 'other',
  ) {
    const [errors, diagnosis] = await Promise.all([
      this.#api.probe(portal, `/pictures/${encodeURIComponent(pictureId)}/errors`),
      this.#api.diagnosePicture(portal, pictureId, categoryId, pictureType),
    ]);
    return { pictureId, errors, diagnosis };
  }

  /**
   * Busca IDs que compartan la referencia del aviso, sin filtrar por estado. `seller_sku` usa el
   * atributo del aviso, o la misma referencia que prueba el alta si ese atributo está ausente.
   */
  async #referenceMatches(portal: PortalId, item: z.infer<typeof ItemSchema>, sellerId: string) {
    const value = item.seller_custom_field;
    const customField = typeof value === 'string' ? value.trim() : undefined;
    const skuAttribute = item.attributes
      ?.find((attribute) => attribute.id === 'SELLER_SKU')
      ?.value_name?.trim();
    const sellerSku =
      skuAttribute === undefined || skuAttribute === '' ? customField : skuAttribute;
    const search = async (filter: 'sku' | 'seller_sku', reference: string | undefined) => {
      if (!reference) return undefined;
      const query = new URLSearchParams({ [filter]: reference, limit: '50' });
      const path = `/users/${encodeURIComponent(sellerId)}/items/search?${query.toString()}`;
      const response = await this.#api.probe(portal, path);
      const result = ReferenceSearchSchema.safeParse(response?.body).data;
      return { status: response?.status, ids: result?.results, total: result?.paging?.total };
    };
    const [sku, sellerSkuResult] = await Promise.all([
      search('sku', customField),
      search('seller_sku', sellerSku),
    ]);
    return { sku, sellerSku: sellerSkuResult };
  }
}
