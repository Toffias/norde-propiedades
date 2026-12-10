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
 * datos personales del contacto (`seller_contact`), la dirección exacta, coordenadas ni el texto de
 * las descripciones (solo su largo, la jerarquía de ubicación y qué campos de contacto tiene).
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

const PlaceNodeSchema = z
  .object({
    id: z.string().nullish(),
    name: z.string().nullish(),
  })
  .loose();

const CoordinateSchema = z.union([z.number(), z.string()]).nullish();
const ContactFieldSchema = z.union([z.string(), z.number()]).nullish();

const LocationSchema = z
  .object({
    country: PlaceNodeSchema.nullish(),
    state: PlaceNodeSchema.nullish(),
    city: PlaceNodeSchema.nullish(),
    neighborhood: PlaceNodeSchema.nullish(),
    address_line: z.string().nullish(),
    latitude: CoordinateSchema,
    longitude: CoordinateSchema,
  })
  .loose();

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
    location: LocationSchema.nullish(),
    seller_contact: SellerContactSchema.nullish(),
  })
  .loose();

function trimmedText(value: string | number | null | undefined): string | undefined {
  if (typeof value === 'number') return String(value);
  const text = value?.trim();
  return text === undefined || text === '' ? undefined : text;
}

function nonEmpty(value: string | number | null | undefined): boolean {
  return trimmedText(value) !== undefined;
}

function hasCoordinate(value: number | string | null | undefined): boolean {
  return typeof value === 'number' ? Number.isFinite(value) : nonEmpty(value);
}

function placeNode(node: z.infer<typeof PlaceNodeSchema> | null | undefined) {
  if (node === undefined || node === null) return undefined;
  return { id: node.id ?? undefined, name: node.name ?? undefined };
}

/** Jerarquía de ubicación resuelta por ML (sin dirección ni coordenadas exactas). */
function locationSummary(location: z.infer<typeof LocationSchema> | null | undefined) {
  if (location === undefined || location === null) return undefined;
  return {
    country: placeNode(location.country),
    state: placeNode(location.state),
    city: placeNode(location.city),
    neighborhood: placeNode(location.neighborhood),
    hasAddressLine: nonEmpty(location.address_line),
    hasCoordinates: hasCoordinate(location.latitude) && hasCoordinate(location.longitude),
  };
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
  }): Promise<Result<PortalListingDiagnosis, ReadError>> {
    const { portal, externalAccountId, externalIds } = input;
    const items: PortalItemDiagnosis[] = [];
    for (const externalId of externalIds) {
      const item = await this.#item(portal, externalId, externalAccountId);
      if (item.isErr()) return err(item.error);
      items.push(item.value);
    }
    const path = `/users/${encodeURIComponent(externalAccountId)}/classifieds_promotion_packs`;
    const packages = await this.#api.get(portal, `${path}?package_content=ALL`);
    if (packages.isErr()) return err(packages.error);
    const user = encodeURIComponent(externalAccountId);
    return ok({
      items,
      packages: packages.value,
      account: await this.#account(portal),
      accountProbes: {
        // Qué aplicaciones pueden actuar sobre la cuenta (otra integración puede cerrar avisos).
        applications: await this.#api.probe(portal, `/users/${user}/applications`),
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
    const fields = Object.fromEntries(
      ITEM_FIELDS.filter((field) => field in raw).map((field) => [field, raw[field]]),
    );
    return ok({
      externalId,
      found: true,
      item: {
        ...fields,
        description_length: descriptionLength,
        location: locationSummary(parsed.data.location),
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
        // Las bajas por duplicado no figuran acá: vacío en un aviso cerrado apunta a eso.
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
      },
    });
  }
}
