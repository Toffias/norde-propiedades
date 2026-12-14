import { randomUUID } from 'node:crypto';

import type {
  CreatedListingState,
  DevelopmentListingContent,
  ListingSource,
  ListingSourceContact,
  MercadoLibrePropertyValidator,
  MercadoLibreValidationOutcome,
  PortalConnector,
  PortalCreatedListing,
  PortalId,
  PortalListingContent,
  PortalListingUpdate,
  PortalSyncError,
  PropertyListingContent,
} from '@norde/core/portals';
import { err, htmlToText, ok, type Result } from '@norde/core/shared';
import { z } from 'zod';

import type { InfraLogger } from '../../../shared/logger';

import {
  BulkItemsSchema,
  ML_BULK_ITEM_LIMIT,
  ML_BULK_ITEMS_PATH,
  bulkItemsPath,
} from './mercadolibre-bulk-items';
import type { MercadoLibreTitleLimits } from './mercadolibre-categories';
import {
  developmentCategory,
  developmentItem,
  developmentProblems,
  developmentUnits,
  ML_DEVELOPMENT_TITLE,
  type ExistingVariation,
} from './mercadolibre-development';
import {
  ItemStateDetailsSchema,
  awaitingStateOf,
  downloadingPictures,
  moderationMessage,
  itemStateDetails,
} from './mercadolibre-item-state';
import {
  ML_MAX_TITLE,
  hasListingType,
  listingTypeIdOf,
  categoryOf,
  listingAttributes,
  itemPermalink,
  listingPictures,
  listingPrice,
  listingProblems,
  listingTitle,
  type MlAttribute,
  sellerContact,
} from './mercadolibre-listing';
import type { MercadoLibreLocations } from './mercadolibre-locations';

const NO_DEVELOPMENT_PACKAGE =
  'La cuenta no tiene un paquete de emprendimientos activo con cupo: MercadoLibre lo activa a pedido, para un solo emprendimiento por paquete.';

/** De dónde sale el token de cada cuenta (`MercadoLibreTokens`, con refresh bajo lock). */
export interface MercadoLibreAccessTokens {
  accessToken(
    portal: PortalId,
  ): Promise<
    Result<
      string,
      { readonly type: 'PortalCredentialsMissing' } | { readonly type: 'PortalUnavailable' }
    >
  >;
}

export interface MercadoLibrePortalConnectorOptions {
  readonly tokens: MercadoLibreAccessTokens;
  readonly locations: MercadoLibreLocations;
  /** El largo del título por categoría (D-27); sin esto, los máximos fijos de siempre. */
  readonly categories?: MercadoLibreTitleLimits;
  readonly logger: InfraLogger;
  readonly apiBaseUrl?: string;
  readonly fetch?: typeof fetch;
  /** La hora de la traza de escrituras (D-43); por defecto, la del sistema. */
  readonly now?: () => Date;
  /** El identificador de cada intento de escritura; por defecto, un UUID al azar. */
  readonly attemptId?: () => string;
  /** La espera entre reintentos de una edición en conflicto (D-37); por defecto, un `setTimeout`. */
  readonly sleep?: (ms: number) => Promise<void>;
}

/**
 * Lo que la búsqueda por `seller_custom_field` encontró de esta publicación: el aviso que un intento
 * anterior ya creó, o el último que se cerró (para republicarlo con `relist`).
 */
interface PreviousListing {
  readonly created?: PortalCreatedListing;
  readonly closedId?: string;
}

/** Intentos de una edición que MercadoLibre rechaza por `item optimistic locking error` (409). */
const OPTIMISTIC_LOCK_ATTEMPTS = 3;
/** La espera antes del reintento `n` es `n` veces esto. */
const OPTIMISTIC_LOCK_BACKOFF_MS = 500;
const OPTIMISTIC_LOCK = /optimistic locking/i;
/** El rechazo de `relist` sobre un aviso que ML ya republicó: existe un sucesor (#304). */
const ALREADY_RELISTED = /already relisted/i;

const ITEM_IN_PATH = /^\/items\/([A-Z]{3}\d{1,20})(?:[/?]|$)/;

/**
 * Lo que identifica una escritura en la traza (D-43): el intento, la ruta sin query, el aviso de
 * MercadoLibre si la ruta lo nombra y la publicación de Norde si el cuerpo la lleva. Del cuerpo
 * solo van los nombres de los campos: nunca valores (contactos, URLs firmadas de fotos).
 */
function writeTrace(
  attemptId: string,
  portal: PortalId,
  method: 'POST' | 'PUT',
  path: string,
  body: object | undefined,
) {
  const sent: Readonly<Record<string, unknown>> = { ...body };
  const route = path.split('?')[0] ?? path;
  return {
    trace: 'mercadolibre.write',
    attemptId,
    portal,
    method,
    path: route,
    externalId: ITEM_IN_PATH.exec(route)?.[1],
    listingId: typeof sent.seller_custom_field === 'string' ? sent.seller_custom_field : undefined,
    fields: Object.keys(sent),
    ...(typeof sent.status === 'string' ? { state: sent.status } : {}),
  };
}

/**
 * Los estados en que MercadoLibre no deja activar el aviso: pedirlo da 400. El aviso queda pausado
 * con el motivo hasta que se resuelva en la cuenta de ML (la conciliación lo ve cuando pasa).
 */
const NOT_ACTIVATABLE: Readonly<Record<string, string>> = {
  under_review:
    'MercadoLibre está revisando el aviso: no se puede activar hasta que termine. Revisalo en la cuenta de MercadoLibre.',
  inactive:
    'MercadoLibre inactivó el aviso: no se puede activar desde Norde. Revisalo en la cuenta de MercadoLibre.',
  payment_required: 'MercadoLibre espera un pago para mostrar el aviso.',
  not_yet_active:
    'MercadoLibre todavía no activó el aviso. Si sigue así, revisalo en la cuenta de MercadoLibre.',
};
const CLOSED_IN_PORTAL =
  'El aviso se cerró en MercadoLibre. Para volver a mostrarlo, publicalo de nuevo.';
/** Cómo se nombra cada estado de moderación al explicar el motivo. */
const MODERATED_STATUS = {
  paused: 'MercadoLibre pausó el aviso',
  under_review: 'MercadoLibre está revisando el aviso',
  inactive: 'MercadoLibre inactivó el aviso',
} as const satisfies Readonly<Record<string, string>>;
const MODERATED_STATUS_BY: Readonly<Record<string, string>> = MODERATED_STATUS;

const CreatedSchema = z.object({
  id: z.string(),
  permalink: z.string().optional(),
  status: z.string().nullish(),
  sub_status: z.array(z.string()).nullish(),
  tags: z.array(z.string()).nullish(),
  stop_time: z.string().nullish(),
  expiration_time: z.string().nullish(),
  warnings: z
    .array(z.object({ code: z.string().nullish(), message: z.string().nullish() }).loose())
    .nullish(),
});

/**
 * Lo que MercadoLibre contesta al crear el aviso, para el log: el estado inicial, hasta cuándo vive
 * y sus advertencias (las da solo en esta respuesta).
 */
function createdDetails(created: z.infer<typeof CreatedSchema>) {
  return {
    status: created.status ?? undefined,
    subStatus: created.sub_status ?? [],
    tags: created.tags ?? [],
    stopTime: created.stop_time ?? undefined,
    expirationTime: created.expiration_time ?? undefined,
    warnings: (created.warnings ?? []).map((w) => ({
      code: w.code ?? undefined,
      message: w.message ?? undefined,
    })),
  };
}
/** `GET /items/{id}/description`. */
const DescriptionSchema = z.object({ plain_text: z.string().nullish() }).loose();
/** Las fotos que MercadoLibre guardó del aviso (`GET /items/{id}`). */
const PicturesSchema = z.object({ pictures: z.array(z.unknown()).nullish() }).loose();
const ItemSchema = ItemStateDetailsSchema.extend({
  listing_type_id: z.string(),
  pictures: z.array(z.object({ id: z.string() }).loose()).nullish(),
  variations: z
    .array(z.object({ id: z.number(), seller_custom_field: z.string().nullish() }).loose())
    .nullish(),
});
const MeSchema = z.object({ id: z.union([z.number(), z.string()]).transform(String) });
/** Los estados con que MercadoLibre da de baja una Tienda Oficial. */
const INACTIVE_STORE: ReadonlySet<string> = new Set(['inactive', 'deleted', 'disabled']);
/** La categoría raíz de Inmuebles en MLA: una tienda que la declara publica en todas sus hojas. */
const REAL_ESTATE_CATEGORY = 'MLA1459';
/** `GET /users/{id}/brands`: las Tiendas Oficiales de la cuenta. */
const BrandsSchema = z
  .object({
    brands: z
      .array(
        z
          .object({
            official_store_id: z.number(),
            status: z.string().nullish(),
            categories_ids: z.array(z.string()).nullish(),
          })
          .loose(),
      )
      .nullish(),
  })
  .loose();
const SearchSchema = z.object({ results: z.array(z.string()) }).loose();
const OwnedItemSchema = z.object({
  id: z.string(),
  last_updated: z.string().nullish(),
  status: z.string().nullish(),
  sub_status: z.array(z.string()).nullish(),
  // Un null explícito indica que no hay referencia. Si falta el campo, no podemos verificarla.
  seller_custom_field: z.string().nullable(),
  permalink: z.string().nullish(),
});
/** Con qué tipo se crea el aviso y, si hace falta, a cuál se destaca después. */
interface Exposure {
  readonly createAs: string;
  readonly featureAs: string | undefined;
}

const PublicationPacksSchema = z.array(
  z
    .object({
      package_type: z.string().nullish(),
      listing_details: z
        .array(
          z
            .object({
              listing_type_id: z.string(),
              remaining_listings: z.number().nullish(),
            })
            .loose(),
        )
        .nullish(),
    })
    .loose(),
);

const LISTING_TYPE_NAMES: Readonly<Record<string, string>> = {
  silver: 'Plata',
  gold: 'Oro',
  gold_premium: 'Oro Premium',
};

/** El motivo, en castellano, cuando ML no deja pasar un aviso a otro tipo (#320). */
function listingTypeRejected(listingTypeId: string): string {
  const name = LISTING_TYPE_NAMES[listingTypeId] ?? listingTypeId;
  return `MercadoLibre no dejó pasar el aviso a ${name}: revisá que la cuenta tenga cupo de ese plan en sus paquetes. El aviso sigue publicado como estaba.`;
}

const DevelopmentPacksSchema = z.array(
  z
    .object({
      listing_details: z
        .array(
          z
            .object({
              listing_type_id: z.string(),
              remaining_listings: z.number().nullish(),
            })
            .loose(),
        )
        .nullish(),
    })
    .loose(),
);
const ErrorSchema = z.object({
  message: z.string().optional(),
  error: z.string().optional(),
  cause: z
    .array(z.object({ code: z.string().optional(), message: z.string().optional() }).loose())
    .optional(),
});

const ValidationCodeSchema = z
  .string()
  .max(160)
  .regex(/^[a-zA-Z0-9_.:[\]-]+$/);
const ValidationResponseSchema = z.object({
  error: ValidationCodeSchema.optional().catch(undefined),
  message: ValidationCodeSchema.optional().catch(undefined),
  cause: z
    .array(
      z.object({
        code: ValidationCodeSchema.optional().catch(undefined),
        type: ValidationCodeSchema.optional().catch(undefined),
        references: z.array(ValidationCodeSchema).optional().catch(undefined),
        message: z.string().max(8_000).optional().catch(undefined),
      }),
    )
    .optional()
    .catch(undefined),
  warnings: z
    .array(z.object({ code: ValidationCodeSchema }))
    .optional()
    .catch(undefined),
});

const TIMEOUT_MS = 20_000;

type Call = Result<unknown, PortalSyncError>;

/** Un pedido enviado: su resultado y los rechazos de ML que el conector trata aparte. */
interface SentCall {
  readonly result: Call;
  /** Una edición rechazada por `optimistic locking` (409, D-37): se vuelve a intentar. */
  readonly optimisticLock: boolean;
  /** Un `relist` sobre un aviso que ML ya republicó (#304): no se crea otro. */
  readonly alreadyRelisted?: boolean;
}

/**
 * Conector de MercadoLibre (inmuebles), por HTTP y sin SDK. Arma el aviso con
 * `mercadolibre-listing.ts`, resuelve la ubicación contra el árbol de ML y traduce las respuestas
 * al error del puerto: 4xx es un rechazo con su motivo, 429/5xx/red es "no respondió" (el job
 * reintenta) y 401 pide volver a conectar la cuenta. Nunca loguea tokens ni datos de contacto.
 */
export class MercadoLibrePortalConnector implements PortalConnector, MercadoLibrePropertyValidator {
  readonly #fetch: typeof fetch;
  readonly #baseUrl: string;
  readonly #now: () => Date;
  readonly #attemptId: () => string;
  readonly #sleep: (ms: number) => Promise<void>;

  constructor(private readonly options: MercadoLibrePortalConnectorOptions) {
    this.#fetch = options.fetch ?? fetch;
    this.#baseUrl = options.apiBaseUrl ?? 'https://api.mercadolibre.com';
    this.#now = options.now ?? (() => new Date());
    this.#attemptId = options.attemptId ?? randomUUID;
    this.#sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  problems(_portal: PortalId, content: PortalListingContent): readonly string[] {
    return content.kind === 'development' ? developmentProblems(content) : listingProblems(content);
  }

  async create(
    portal: PortalId,
    content: PortalListingContent,
  ): Promise<Result<PortalCreatedListing, PortalSyncError>> {
    if (content.kind === 'development') return this.#createDevelopment(portal, content);
    const draft = await this.#propertyCreateDraft(content);
    if (draft.isErr()) return err(draft.error);
    const user = await this.#userId(portal);
    if (user.isErr()) return err(user.error);
    const existing = await this.#createdBefore(portal, user.value, content.listingId);
    if (existing.isErr()) return err(existing.error);
    // Un intento anterior lo creó sin llegar a revisarlo: su contenido no está confirmado.
    if (existing.value.created !== undefined) {
      return ok({ ...existing.value.created, contentPending: true });
    }
    const exposure = await this.#exposure(portal, user.value, listingTypeIdOf(content));
    if (exposure.isErr()) return err(exposure.error);
    if (existing.value.closedId !== undefined) {
      const relisted = await this.#relist(portal, existing.value.closedId, content, exposure.value);
      if (relisted.isErr()) return err(relisted.error);
      if (relisted.value !== undefined) return ok(relisted.value);
    }
    const store = await this.#officialStore(portal, user.value, undefined, draft.value.category_id);
    if (store.isErr()) return err(store.error);
    const created = await this.#call(portal, 'POST', '/items', {
      ...draft.value,
      listing_type_id: exposure.value.createAs,
      official_store_id: store.value,
    });
    if (created.isErr()) return err(created.error);
    const parsed = CreatedSchema.safeParse(created.value);
    if (!parsed.success) return this.#unexpected(portal, '/items');
    this.options.logger.info(
      {
        portal,
        externalId: parsed.data.id,
        officialStoreId: store.value,
        ...createdDetails(parsed.data),
      },
      'MercadoLibre listing created',
    );
    const confirmed = await this.#checkCreated(portal, parsed.data.id, {
      description: draft.value.description.plain_text,
      pictures: listingPictures(content.source),
    });
    const featured = await this.#feature(portal, parsed.data.id, exposure.value);
    return ok({
      ...awaitingState(parsed.data),
      externalId: parsed.data.id,
      permalink: parsed.data.permalink ?? itemPermalink(parsed.data.id),
      ...(confirmed && featured ? {} : { contentPending: true }),
    });
  }

  async validatePropertyCreate(
    content: PropertyListingContent,
    expectedSellerId: string,
    compareWithoutAttribute?: string,
  ): ReturnType<MercadoLibrePropertyValidator['validatePropertyCreate']> {
    const portal = 'mercadolibre';
    const token = await this.options.tokens.accessToken(portal);
    if (token.isErr()) return err(token.error);
    const user = await this.#userId(portal, token.value);
    if (user.isErr()) return err(user.error);
    if (user.value !== expectedSellerId) return err({ type: 'PortalAccountChanged' });

    const draft = await this.#propertyCreateDraft(content);
    if (draft.isErr()) return err(draft.error);
    const store = await this.#officialStore(
      portal,
      user.value,
      token.value,
      draft.value.category_id,
    );
    if (store.isErr()) return err(store.error);
    const payload = { ...draft.value, official_store_id: store.value };
    if (
      compareWithoutAttribute !== undefined &&
      !payload.attributes.some((attribute) => attribute.id === compareWithoutAttribute)
    ) {
      return err({
        type: 'PortalRejected',
        reason: 'El atributo no forma parte del cuerpo de alta.',
      });
    }

    const baseline = await this.#validatePayload(token.value, payload);
    if (baseline.isErr()) return err(baseline.error);
    const result = {
      ...baseline.value,
      payload: {
        categoryId: payload.category_id,
        officialStoreId: payload.official_store_id,
        listingTypeId: payload.listing_type_id,
        pictureCount: payload.pictures.length,
        attributeCount: payload.attributes.length,
        descriptionLength: payload.description.plain_text.length,
      },
    };
    if (compareWithoutAttribute === undefined) return ok(result);

    const variant = await this.#validatePayload(token.value, {
      ...payload,
      attributes: payload.attributes.filter(
        (attribute) => attribute.id !== compareWithoutAttribute,
      ),
    });
    if (variant.isErr()) return err(variant.error);
    return ok({
      ...result,
      comparison: { ...variant.value, omittedAttribute: compareWithoutAttribute },
    });
  }

  async #validatePayload(
    token: string,
    payload: { readonly attributes: readonly MlAttribute[] },
  ): Promise<Result<MercadoLibreValidationOutcome, PortalSyncError>> {
    const response = await this.#request(
      'mercadolibre',
      'POST',
      '/items/validate',
      token,
      payload,
      'error',
    );
    if (response.isErr()) return err(response.error);
    const { value } = response;
    const body: unknown = await value.json().catch(() => undefined);
    const parsed = ValidationResponseSchema.safeParse(body).data;
    const sentAttributeIds = new Set(payload.attributes.map((attribute) => attribute.id));
    return ok({
      httpStatus: value.status,
      requestId: ValidationCodeSchema.safeParse(value.headers.get('x-request-id')).data,
      errorCode: parsed?.error,
      messageCode: parsed?.message,
      causes: (parsed?.cause ?? []).map((cause) => ({
        code: cause.code,
        type: cause.type,
        references: cause.references ?? [],
        attributeIds: [
          ...new Set(
            (cause.message?.match(/\b[A-Z][A-Z0-9_]+\b/g) ?? []).filter((id) =>
              sentAttributeIds.has(id),
            ),
          ),
        ],
      })),
      warnings: (parsed?.warnings ?? []).map((warning) => warning.code),
    });
  }

  async update(
    portal: PortalId,
    externalId: string,
    change: {
      readonly content: PortalListingContent;
      readonly contentChanged: boolean;
      readonly picturesChanged: boolean;
      readonly state: 'active' | 'paused';
    },
  ): Promise<Result<PortalListingUpdate, PortalSyncError>> {
    const path = `/items/${encodeURIComponent(externalId)}`;
    const current = await this.#call(portal, 'GET', path);
    if (current.isErr()) return err(current.error);
    const item = ItemSchema.safeParse(current.value);
    if (!item.success) return this.#unexpected(portal, path);
    if (item.data.status !== 'active') {
      this.options.logger.info(
        { portal, ...itemStateDetails(item.data) },
        'MercadoLibre listing not active',
      );
    }
    // Vencido o dado de baja en MercadoLibre: no se puede reactivar.
    if (item.data.status === 'closed') {
      return ok({ state: 'closed', permalink: undefined, reason: CLOSED_IN_PORTAL });
    }

    // ML guarda el contenido aunque el aviso esté pausado: solo se manda si cambió.
    const content = change.contentChanged ? change.content : undefined;
    if (content?.kind === 'development') {
      // Sin unidades el emprendimiento solo se pausa: ML no admite un aviso sin variaciones.
      if (developmentUnits(content.source).length > 0) {
        const existing = (item.data.variations ?? []).map((v) => ({
          id: v.id,
          unitId: v.seller_custom_field ?? undefined,
        }));
        const sent = await this.#sendDevelopment(portal, path, content, existing);
        if (sent.isErr()) return err(sent.error);
      }
    } else if (content) {
      const body = await this.#itemBody(content);
      if (body.isErr()) return err(body.error);
      // Con las mismas fotos se mandan las que ML ya tiene, por su ID (guía "Trabajar con
      // imágenes"): no vuelve a descargar los links firmados ni a procesar las fotos (D-28).
      const kept = (item.data.pictures ?? []).map((picture) => ({ id: picture.id }));
      const pictures = !change.picturesChanged && kept.length > 0 ? kept : body.value.pictures;
      const updated = await this.#call(portal, 'PUT', path, { ...body.value, pictures });
      if (updated.isErr()) return err(updated.error);
      const description = await this.#sendDescription(
        portal,
        path,
        htmlToText(content.source.description),
      );
      if (description.isErr()) return err(description.error);
      // Con plan, el tipo de aviso tiene que ser ese (ADR 0062). Sin plan (un aviso de antes), se
      // compara simple contra destacado: uno vinculado de Tokko en `gold` o `gold_special` ya es
      // destacado y no se pasa a `gold_premium` (otro costo y otro cupo).
      if (!hasListingType(item.data.listing_type_id, content)) {
        const listingTypeId = listingTypeIdOf(content);
        const upgraded = await this.#call(portal, 'POST', `${path}/listing_type`, {
          id: listingTypeId,
        });
        if (upgraded.isErr()) {
          return err(
            upgraded.error.type === 'PortalRejected'
              ? { type: 'PortalRejected', reason: listingTypeRejected(listingTypeId) }
              : upgraded.error,
          );
        }
      }
    }

    const awaiting = awaitingStateOf(item.data);
    if (change.state === 'active' && awaiting !== undefined) {
      return ok({ state: awaiting.state, permalink: undefined, reason: awaiting.reason });
    }
    const blocked = NOT_ACTIVATABLE[item.data.status];
    if (change.state === 'active' && blocked !== undefined) {
      const moderated = MODERATED_STATUS_BY[item.data.status];
      const reason =
        moderated === undefined
          ? blocked
          : await this.#moderationReason(portal, externalId, moderated);
      return ok({ state: 'paused', permalink: undefined, reason });
    }
    const waitingPictures =
      item.data.status === 'paused' && downloadingPictures(item.data.sub_status);
    if (
      item.data.status !== change.state &&
      blocked === undefined &&
      !(change.state === 'active' && waitingPictures)
    ) {
      // La guía de inmuebles pide el contacto completo (con el WhatsApp) en toda actualización
      // desde el 01/10/2026: va también al pausar o activar (D-17).
      const moved = await this.#call(portal, 'PUT', path, {
        status: change.state,
        seller_contact: sellerContact(change.content.source),
      });
      if (moved.isErr()) {
        // Una pausa preventiva de ML (`moderation_penalty`) se reactiva corrigiendo el motivo
        // (D-38): se intenta; si ML todavía no la deja, queda pausada con el motivo y qué hacer.
        if (moved.error.type === 'PortalRejected' && moderationPaused(item.data)) {
          this.options.logger.info(
            { portal, ...itemStateDetails(item.data) },
            'MercadoLibre kept the moderated listing paused',
          );
          const reason = await this.#moderationReason(portal, externalId, MODERATED_STATUS.paused);
          return ok({ state: 'paused', permalink: undefined, reason });
        }
        return err(moved.error);
      }
    }
    return ok({ state: change.state, permalink: undefined });
  }

  /** El motivo de la última moderación del aviso y qué hacer (D-39); si ML no lo da, el genérico. */
  async #moderationReason(portal: PortalId, externalId: string, what: string): Promise<string> {
    const read = await this.#call(
      portal,
      'GET',
      `/moderations/last_moderation/${encodeURIComponent(externalId)}-ITM`,
    );
    return moderationMessage(what, read.isOk() ? read.value : undefined);
  }

  async close(portal: PortalId, externalId: string): Promise<Result<void, PortalSyncError>> {
    const path = `/items/${encodeURIComponent(externalId)}`;
    const current = await this.#call(portal, 'GET', path);
    if (current.isErr()) return err(current.error);
    const item = ItemSchema.safeParse(current.value);
    if (item.success && item.data.status === 'closed') return ok(undefined);
    // MercadoLibre conserva el ítem de prueba que creó con 402, pero rechaza cambiarle el estado.
    // Al pedir la baja de ese borrador se deja de seguir en Norde, sin modificarlo en el portal.
    if (
      item.success &&
      item.data.id === externalId &&
      item.data.status === 'payment_required' &&
      item.data.tags?.includes('test_item') === true
    ) {
      this.options.logger.info(
        { portal, ...itemStateDetails(item.data) },
        'MercadoLibre unpaid test listing released locally',
      );
      return ok(undefined);
    }
    const closed = await this.#call(portal, 'PUT', path, { status: 'closed' });
    return closed.isErr() ? err(closed.error) : ok(undefined);
  }

  /** El mismo cuerpo de alta se usa para publicar y para el validador de ML. */
  async #propertyCreateDraft(content: PropertyListingContent) {
    const category = categoryOf(content.source.kind, content.operation);
    if (category === undefined) {
      return err({
        type: 'PortalRejected' as const,
        reason: 'MercadoLibre no tiene categoría para este aviso.',
      });
    }
    const body = await this.#itemBody(content);
    if (body.isErr()) return err(body.error);
    return ok({
      ...body.value,
      // En el alta de venta, ML rechaza este atributo aunque figure en avisos ya guardados.
      attributes:
        category === 'MLA401686'
          ? body.value.attributes.filter((attribute) => attribute.id !== 'WITH_GATED_COMMUNITY')
          : body.value.attributes,
      seller_custom_field: content.listingId,
      category_id: category,
      available_quantity: 1,
      buying_mode: 'classified',
      condition: 'not_specified',
      listing_type_id: listingTypeIdOf(content),
      channels: ['marketplace'],
      description: { plain_text: htmlToText(content.source.description) },
    });
  }

  /** Lo que comparten el alta y la edición: título, precio, fotos, atributos, ubicación, contacto. */
  async #itemBody(content: PropertyListingContent) {
    const { source } = content;
    const price = listingPrice(content);
    if (price === undefined) {
      return err({ type: 'PortalRejected' as const, reason: 'La operación no tiene precio.' });
    }
    const place = await this.#place(source);
    if (place.isErr()) return err(place.error);
    const category = categoryOf(source.kind, content.operation);
    const titleLength =
      category === undefined ? ML_MAX_TITLE : await this.#titleLength(category, ML_MAX_TITLE);
    return ok({
      title: listingTitle(source, titleLength),
      price: price.price,
      currency_id: price.currency,
      pictures: listingPictures(source),
      attributes: listingAttributes(content),
      ...place.value,
    });
  }

  /** La ubicación (contra el árbol de ML) y el contacto del aviso. */
  async #place(source: {
    readonly location: ListingSource['location'];
    readonly address: string | undefined;
    readonly coordinates: ListingSource['coordinates'];
    readonly contact: ListingSourceContact;
  }): Promise<Result<object, PortalSyncError>> {
    const location = await this.options.locations.resolve(source.location);
    if (location.isErr()) {
      return err(
        location.error.type === 'LocationNotFound'
          ? { type: 'PortalRejected', reason: location.error.reason }
          : { type: 'PortalUnavailable' },
      );
    }
    return ok({
      location: {
        ...location.value,
        ...(source.address === undefined ? {} : { address_line: source.address }),
        ...(source.coordinates === undefined
          ? {}
          : { latitude: source.coordinates.latitude, longitude: source.coordinates.longitude }),
      },
      seller_contact: sellerContact(source),
    });
  }

  /**
   * Publica el emprendimiento: un ítem en "Emprendimientos" con las unidades como variaciones. El
   * tipo de aviso es el del paquete de emprendimientos de la cuenta (ML lo da a pedido).
   */
  async #createDevelopment(
    portal: PortalId,
    content: DevelopmentListingContent,
  ): Promise<Result<PortalCreatedListing, PortalSyncError>> {
    const category = developmentCategory(content.source);
    if (category === undefined) {
      return err({
        type: 'PortalRejected',
        reason: 'MercadoLibre no tiene categoría de emprendimientos para estas unidades.',
      });
    }
    const user = await this.#userId(portal);
    if (user.isErr()) return err(user.error);
    // Antes que el cupo: un aviso que ya se creó ya lo consumió.
    const existing = await this.#createdBefore(portal, user.value, content.listingId);
    if (existing.isErr()) return err(existing.error);
    // Un emprendimiento cerrado no se republica con `relist`: sus unidades se arman de nuevo. Uno que
    // un intento anterior creó sin llegar a revisarlo no tiene el contenido confirmado.
    if (existing.value.created !== undefined) {
      return ok({ ...existing.value.created, contentPending: true });
    }
    const store = await this.#officialStore(portal, user.value, undefined, category);
    if (store.isErr()) return err(store.error);
    const listingType = await this.#developmentListingType(portal, user.value);
    if (listingType.isErr()) return err(listingType.error);
    const place = await this.#place(content.source);
    if (place.isErr()) return err(place.error);
    const item = developmentItem(
      content,
      [],
      await this.#titleLength(category, ML_DEVELOPMENT_TITLE),
    );
    const description = htmlToText(content.source.description);
    const created = await this.#call(portal, 'POST', '/items', {
      ...item,
      ...place.value,
      official_store_id: store.value,
      seller_custom_field: content.listingId,
      category_id: category,
      available_quantity: item.variations.length,
      buying_mode: 'classified',
      condition: 'new',
      listing_type_id: listingType.value,
      channels: ['marketplace'],
      description: { plain_text: description },
    });
    if (created.isErr()) return err(created.error);
    const parsed = CreatedSchema.safeParse(created.value);
    if (!parsed.success) return this.#unexpected(portal, '/items');
    this.options.logger.info(
      {
        portal,
        externalId: parsed.data.id,
        units: item.variations.length,
        officialStoreId: store.value,
        ...createdDetails(parsed.data),
      },
      'MercadoLibre development listing created',
    );
    const confirmed = await this.#checkCreated(portal, parsed.data.id, {
      description,
      pictures: item.pictures,
    });
    return ok({
      ...awaitingState(parsed.data),
      externalId: parsed.data.id,
      permalink: parsed.data.permalink ?? itemPermalink(parsed.data.id),
      ...(confirmed ? {} : { contentPending: true }),
    });
  }

  /**
   * Manda el contenido del emprendimiento: las variaciones ya publicadas van con su ID (se
   * reconocen por la unidad), las nuevas sin ID y las que no van, ML las borra. El precio lo lleva
   * cada variación.
   */
  async #sendDevelopment(
    portal: PortalId,
    path: string,
    content: DevelopmentListingContent,
    existing: readonly ExistingVariation[],
  ): Promise<Result<void, PortalSyncError>> {
    const place = await this.#place(content.source);
    if (place.isErr()) return err(place.error);
    const category = developmentCategory(content.source);
    const titleLength =
      category === undefined
        ? ML_DEVELOPMENT_TITLE
        : await this.#titleLength(category, ML_DEVELOPMENT_TITLE);
    const { title, pictures, attributes, variations } = developmentItem(
      content,
      existing,
      titleLength,
    );
    const updated = await this.#call(portal, 'PUT', path, {
      title,
      pictures,
      attributes,
      variations,
      ...place.value,
    });
    if (updated.isErr()) return err(updated.error);
    const description = await this.#sendDescription(
      portal,
      path,
      htmlToText(content.source.description),
    );
    return description.isErr() ? err(description.error) : ok(undefined);
  }

  /**
   * El aviso que ya se creó para esta publicación, si hay (ADR 0024): cuando ML crea el ítem pero
   * la respuesta no llega (se vence el pedido), el reintento lo encuentra por el
   * `seller_custom_field` y no publica otro.
   *
   * La búsqueda no alcanza como prueba: la cuenta tiene avisos que Norde no creó (los de Tokko).
   * Solo se toma un aviso cuyo `seller_custom_field` es el ID de esta publicación.
   */
  async #createdBefore(
    portal: PortalId,
    userId: string,
    listingId: string,
  ): Promise<Result<PreviousListing, PortalSyncError>> {
    // La guía de MercadoLibre busca el `seller_custom_field` con `sku` y el atributo `SELLER_SKU`
    // con `seller_sku`: se consultan los dos, y lo que decide es el campo del aviso.
    const results: string[] = [];
    for (const param of ['sku', 'seller_sku']) {
      const query = new URLSearchParams({ [param]: listingId });
      const path = `/users/${encodeURIComponent(userId)}/items/search?${query.toString()}`;
      const found = await this.#call(portal, 'GET', path);
      if (found.isErr()) return err(found.error);
      const search = SearchSchema.safeParse(found.value);
      if (!search.success) return this.#unexpected(portal, '/items/search');
      results.push(...search.data.results);
    }
    const candidates = [...new Set(results)];
    if (candidates.length === 0) return ok({});
    // El último aviso cerrado de esta publicación: al republicar se intenta `relist` sobre él.
    let closed: { readonly id: string; readonly updated: string } | undefined;

    for (let i = 0; i < candidates.length; i += ML_BULK_ITEM_LIMIT) {
      const batch = candidates.slice(i, i + ML_BULK_ITEM_LIMIT);
      const path = bulkItemsPath(batch);
      const read = await this.#call(portal, 'GET', path);
      if (read.isErr()) return err(read.error);
      const items = BulkItemsSchema.safeParse(read.value);
      if (!items.success) return this.#unexpected(portal, ML_BULK_ITEMS_PATH);

      const byId = new Map(items.data.map((entry) => [entry.id, entry]));
      for (const id of batch) {
        const entry = byId.get(id);
        if (entry?.status_code === 404) continue;
        const item = OwnedItemSchema.safeParse(entry?.body);
        // Si no se pudo verificar un candidato, no se arriesga un alta duplicada.
        if (entry?.status_code !== 200 || !item.success || item.data.id !== id) {
          return this.#unexpected(portal, ML_BULK_ITEMS_PATH);
        }
        if (item.data.seller_custom_field !== listingId) continue;
        if (!item.data.status) return this.#unexpected(portal, ML_BULK_ITEMS_PATH);
        // Un aviso cerrado no se reactiva: al republicar se lo republica (`relist`) o se crea otro.
        if (item.data.status === 'closed') {
          const updated = item.data.last_updated ?? '';
          if (closed === undefined || updated > closed.updated) closed = { id, updated };
          continue;
        }
        this.options.logger.warn(
          { portal, externalId: id },
          'MercadoLibre listing was already created: taking it instead of posting another',
        );
        // Puede estar todavía en proceso o impago: se sigue sobre ese aviso, sin darlo por activo.
        return ok({
          created: {
            ...awaitingState(item.data),
            externalId: id,
            permalink: item.data.permalink ?? undefined,
          },
        });
      }
    }
    this.options.logger.warn(
      { portal, found: candidates.length, closed: closed?.id },
      'MercadoLibre search returned no reusable listing',
    );
    return ok(closed === undefined ? {} : { closedId: closed.id });
  }

  /** El `user_id` de la cuenta en ML. */
  async #userId(portal: PortalId, token?: string): Promise<Result<string, PortalSyncError>> {
    const me = await this.#call(portal, 'GET', '/users/me', undefined, token);
    if (me.isErr()) return err(me.error);
    const user = MeSchema.safeParse(me.value);
    return user.success ? ok(user.data.id) : this.#unexpected(portal, '/users/me');
  }

  /**
   * La Tienda Oficial de la cuenta: MercadoLibre exige `official_store_id` en el alta de los avisos
   * de una cuenta vinculada a una, y `null` si no tiene. Si ML rechaza la consulta (4xx), se toma
   * como una cuenta sin tienda. Con más de una (multimarca), ML no documenta un criterio (D-32): se
   * prefiere la que declara la categoría del aviso (o la de Inmuebles) entre sus `categories_ids`,
   * después la que está `active`, y entre iguales la primera que informa ML.
   */
  async #officialStore(
    portal: PortalId,
    userId: string,
    token?: string,
    categoryId?: string,
  ): Promise<Result<number | null, PortalSyncError>> {
    const read = await this.#call(
      portal,
      'GET',
      `/users/${encodeURIComponent(userId)}/brands`,
      undefined,
      token,
    );
    if (read.isErr()) return read.error.type === 'PortalRejected' ? ok(null) : err(read.error);
    const parsed = BrandsSchema.safeParse(read.value);
    if (!parsed.success) return this.#unexpected(portal, '/brands');
    const brands = parsed.data.brands ?? [];
    // Solo se descarta una tienda que ML informa dada de baja: cualquier otro estado sirve.
    const score = (brand: (typeof brands)[number]) => {
      const categories = brand.categories_ids ?? [];
      const covers =
        categoryId !== undefined &&
        (categories.includes(categoryId) || categories.includes(REAL_ESTATE_CATEGORY));
      return (covers ? 2 : 0) + ((brand.status ?? '').toLowerCase() === 'active' ? 1 : 0);
    };
    const stores = brands
      .filter((brand) => !INACTIVE_STORE.has((brand.status ?? '').toLowerCase()))
      .map((brand, order) => ({ brand, order, score: score(brand) }))
      .sort((a, b) => b.score - a.score || a.order - b.order)
      .map(({ brand }) => brand.official_store_id);
    if (stores.length === 0) {
      // Una cuenta `brand` sin tienda publica con `null`, y la guía pide el ID: queda a la vista.
      this.options.logger.warn(
        {
          portal,
          fields: Object.keys(parsed.data),
          brands: brands.map((b) => ({ store: b.official_store_id, status: b.status })),
        },
        'MercadoLibre account has no usable official store: posting with null',
      );
    }
    if (stores.length > 1) {
      this.options.logger.warn(
        { portal, stores },
        'MercadoLibre account has several official stores: using the one that fits best',
      );
    }
    return ok(stores[0] ?? null);
  }

  /**
   * Con qué tipo se crea el aviso para que termine con el plan pedido (ADR 0062). Plata, o un plan
   * con cupo en un paquete de publicaciones (los mixtos traen Oro u Oro Premium para el alta): se
   * crea directo. Un destaque que solo está en un paquete de destaques no sirve para el alta: se
   * crea en Plata y después se destaca, como pide la guía de paquetes de inmuebles.
   */
  async #exposure(
    portal: PortalId,
    userId: string,
    listingTypeId: string,
  ): Promise<Result<Exposure, PortalSyncError>> {
    if (listingTypeId === 'silver') return ok({ createAs: listingTypeId, featureAs: undefined });
    const query = new URLSearchParams({ package_content: 'publications', status: 'active' });
    const packsPath = `/users/${encodeURIComponent(userId)}/classifieds_promotion_packs?${query.toString()}`;
    const packs = await this.#call(portal, 'GET', packsPath);
    if (packs.isErr()) return err(packs.error);
    const parsed = PublicationPacksSchema.safeParse(packs.value);
    if (!parsed.success) return this.#unexpected(portal, '/classifieds_promotion_packs');
    const direct = parsed.data.some((pack) =>
      (pack.listing_details ?? []).some(
        (d) =>
          d.listing_type_id === listingTypeId &&
          (pack.package_type === 'unlimited' ||
            d.remaining_listings === null ||
            d.remaining_listings === undefined ||
            d.remaining_listings > 0),
      ),
    );
    return ok(
      direct
        ? { createAs: listingTypeId, featureAs: undefined }
        : { createAs: 'silver', featureAs: listingTypeId },
    );
  }

  /**
   * Destaca el aviso recién creado en Plata, si el plan lo pide. Si ML no lo deja, el aviso queda
   * publicado en Plata y con el contenido pendiente: la próxima sincronización vuelve a pedir el
   * tipo y, si ML sigue sin dejarlo, muestra el motivo. Devuelve si quedó como se pidió.
   */
  async #feature(portal: PortalId, externalId: string, exposure: Exposure): Promise<boolean> {
    if (exposure.featureAs === undefined) return true;
    const path = `/items/${encodeURIComponent(externalId)}/listing_type`;
    const featured = await this.#call(portal, 'POST', path, { id: exposure.featureAs });
    if (featured.isErr()) {
      this.options.logger.warn(
        { portal, externalId, listingType: exposure.featureAs, error: featured.error.type },
        'MercadoLibre did not feature the new listing',
      );
      return false;
    }
    return true;
  }

  /** El tipo de aviso de un paquete de emprendimientos activo y con cupo. */
  async #developmentListingType(
    portal: PortalId,
    userId: string,
  ): Promise<Result<string, PortalSyncError>> {
    const query = new URLSearchParams({ package_content: 'developments', status: 'active' });
    const packsPath = `/users/${encodeURIComponent(userId)}/classifieds_promotion_packs?${query.toString()}`;
    const packs = await this.#call(portal, 'GET', packsPath);
    if (packs.isErr()) return err(packs.error);
    const parsed = DevelopmentPacksSchema.safeParse(packs.value);
    if (!parsed.success) return this.#unexpected(portal, '/classifieds_promotion_packs');
    const detail = parsed.data
      .flatMap((pack) => pack.listing_details ?? [])
      .find((d) => (d.remaining_listings ?? 0) > 0);
    return detail === undefined
      ? err({ type: 'PortalRejected', reason: NO_DEVELOPMENT_PACKAGE })
      : ok(detail.listing_type_id);
  }

  /**
   * Republica el último aviso cerrado de esta publicación (`POST /items/{id}/relist`, D-34): ML lo
   * vincula con el anterior y, dentro de los 60 días del cierre, conserva sus visitas. Se republica
   * con el tipo de aviso pedido y se le manda el contenido de hoy. Si ML no lo deja porque el aviso
   * no se puede republicar, devuelve `undefined` y se crea uno nuevo.
   *
   * Si ML responde que ya se republicó, no se crea otro (#304): el sucesor existe aunque la búsqueda
   * todavía no lo muestre (un `relist` cuya respuesta se perdió y el reintento llegó antes que el
   * índice), y un alta nueva duplicaría el aviso. Se rechaza con el motivo, para revisarlo en ML.
   */
  async #relist(
    portal: PortalId,
    closedId: string,
    content: PropertyListingContent,
    exposure: Exposure,
  ): Promise<Result<PortalCreatedListing | undefined, PortalSyncError>> {
    const price = listingPrice(content);
    if (price === undefined) return ok(undefined);
    // Directo con `#send`: el reintento por `optimistic locking` de `#call` es solo para un PUT.
    const relist = await this.#send(
      portal,
      'POST',
      `/items/${encodeURIComponent(closedId)}/relist`,
      {
        price: price.price,
        quantity: 1,
        listing_type_id: exposure.createAs,
      },
      undefined,
    );
    const relisted = relist.result;
    if (relisted.isErr()) {
      if (relisted.error.type !== 'PortalRejected') return err(relisted.error);
      if (relist.alreadyRelisted === true) {
        this.options.logger.warn(
          { portal, closedId },
          'MercadoLibre already relisted the closed listing: not posting another',
        );
        return err({ type: 'PortalRejected', reason: alreadyRelistedReason(closedId) });
      }
      this.options.logger.warn(
        { portal, closedId, reason: relisted.error.reason },
        'MercadoLibre did not relist the closed listing: posting a new one',
      );
      return ok(undefined);
    }
    const parsed = CreatedSchema.safeParse(relisted.value);
    if (!parsed.success) return this.#unexpected(portal, '/items/relist');
    const externalId = parsed.data.id;
    this.options.logger.info(
      { portal, externalId, closedId, ...createdDetails(parsed.data) },
      'MercadoLibre listing relisted',
    );
    // El aviso nuevo ya existe: si mandarle el contenido falla, queda pendiente y la próxima
    // sincronización se lo vuelve a mandar.
    const path = `/items/${encodeURIComponent(externalId)}`;
    const body = await this.#itemBody(content);
    const sent = body.isOk() ? await this.#call(portal, 'PUT', path, body.value) : body;
    const description = sent.isOk()
      ? await this.#sendDescription(portal, path, htmlToText(content.source.description))
      : sent;
    if (description.isErr()) {
      this.options.logger.warn(
        { portal, externalId, error: description.error.type },
        'MercadoLibre relisted listing kept its old content',
      );
    }
    const featured = await this.#feature(portal, externalId, exposure);
    return ok({
      ...awaitingState(parsed.data),
      externalId,
      permalink: parsed.data.permalink ?? itemPermalink(externalId),
      ...(description.isErr() || !featured ? { contentPending: true } : {}),
    });
  }

  /**
   * Revisa el aviso recién creado: MercadoLibre puede crearlo sin la descripción o sin las fotos del
   * alta (las descarga después, de los links firmados). Si falta la descripción la manda aparte y,
   * si no guardó ninguna foto, las vuelve a mandar. El aviso ya existe: un fallo acá no deshace el
   * alta. Devuelve si el contenido quedó confirmado; si no (un envío falló, no se pudo leer el
   * aviso o guardó menos fotos), la sincronización lo vuelve a mandar al mismo aviso.
   */
  async #checkCreated(
    portal: PortalId,
    externalId: string,
    sent: { readonly description: string; readonly pictures: readonly { source: string }[] },
  ): Promise<boolean> {
    const { logger } = this.options;
    const path = `/items/${encodeURIComponent(externalId)}`;
    let confirmed = true;
    if (sent.description.trim() !== '') {
      const stored = await this.#call(portal, 'GET', `${path}/description`);
      const text = stored.isOk()
        ? DescriptionSchema.safeParse(stored.value).data?.plain_text
        : undefined;
      if (text === undefined || text === null || text.trim() === '') {
        const posted = await this.#call(portal, 'POST', `${path}/description`, {
          plain_text: sent.description,
        });
        if (posted.isErr()) {
          confirmed = false;
          logger.warn(
            { portal, externalId, error: posted.error.type },
            'MercadoLibre listing created without its description',
          );
        } else {
          logger.info({ portal, externalId }, 'MercadoLibre listing description sent apart');
        }
      }
    }
    if (sent.pictures.length === 0) return confirmed;
    const item = await this.#call(portal, 'GET', path);
    if (item.isErr()) {
      logger.warn(
        { portal, externalId, error: item.error.type },
        'MercadoLibre listing pictures could not be checked',
      );
      return false;
    }
    const stored = PicturesSchema.safeParse(item.value).data?.pictures ?? [];
    // Una foto repetida (la de una unidad que también es del emprendimiento) ML la guarda una vez.
    const expected = new Set(sent.pictures.map((picture) => picture.source)).size;
    if (stored.length >= expected) return confirmed;
    if (stored.length > 0) {
      // Una carga parcial: la próxima sincronización manda todas las fotos al mismo aviso.
      logger.warn(
        { portal, externalId, sent: expected, stored: stored.length },
        'MercadoLibre listing created with some of its pictures',
      );
      return false;
    }
    const resent = await this.#call(portal, 'PUT', path, { pictures: sent.pictures });
    logger.warn(
      {
        portal,
        externalId,
        sent: sent.pictures.length,
        resent: resent.isOk(),
        ...(resent.isErr() ? { error: resent.error.type } : {}),
      },
      'MercadoLibre listing created without pictures',
    );
    return confirmed && resent.isOk();
  }

  /** El largo máximo del título en la categoría, o `fallback` si ML no lo informa. */
  async #titleLength(categoryId: string, fallback: number): Promise<number> {
    return (await this.options.categories?.titleLimit(categoryId)) ?? fallback;
  }

  /**
   * Reemplaza la descripción. `PUT` solo cambia una que existe: si el aviso no tiene (se creó sin
   * ella), MercadoLibre lo rechaza y se crea con `POST`.
   */
  async #sendDescription(portal: PortalId, path: string, text: string): Promise<Call> {
    const replaced = await this.#call(portal, 'PUT', `${path}/description`, { plain_text: text });
    if (replaced.isOk() || replaced.error.type !== 'PortalRejected') return replaced;
    return this.#call(portal, 'POST', `${path}/description`, { plain_text: text });
  }

  async #request(
    portal: PortalId,
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    token: string,
    body?: object,
    redirect?: 'error',
  ): Promise<Result<Response, PortalSyncError>> {
    try {
      const response = await this.#fetch(`${this.#baseUrl}${path}`, {
        method,
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        ...(redirect === undefined ? {} : { redirect }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      return ok(response);
    } catch (error) {
      this.options.logger.error({ err: error, portal, method, path }, 'MercadoLibre unreachable');
      return err({ type: 'PortalUnavailable' });
    }
  }

  /**
   * Un pedido a MercadoLibre. Una edición (`PUT`) que ML rechaza por `item optimistic locking error`
   * (otro cambio del mismo ítem en curso) se reintenta después de volver a leer el ítem, con espera
   * creciente y hasta `OPTIMISTIC_LOCK_ATTEMPTS` veces; si sigue en conflicto queda como no
   * disponible, para que el job lo reintente más tarde (D-37).
   */
  async #call(
    portal: PortalId,
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    body?: object,
    accessToken?: string,
  ): Promise<Call> {
    for (let attempt = 1; ; attempt += 1) {
      const sent = await this.#send(portal, method, path, body, accessToken);
      if (!sent.optimisticLock) return sent.result;
      if (attempt >= OPTIMISTIC_LOCK_ATTEMPTS) {
        this.options.logger.warn(
          { portal, method, path, attempts: attempt },
          'MercadoLibre optimistic locking conflict persists: leaving it for a later retry',
        );
        return err({ type: 'PortalUnavailable' });
      }
      this.options.logger.warn(
        { portal, method, path, attempt },
        'MercadoLibre optimistic locking conflict: reading the item again before retrying',
      );
      await this.#sleep(OPTIMISTIC_LOCK_BACKOFF_MS * attempt);
      const item = ITEM_IN_PATH.exec(path)?.[1];
      if (item !== undefined) {
        const reread = await this.#send(portal, 'GET', `/items/${item}`, undefined, accessToken);
        if (reread.result.isErr()) return reread.result;
      }
    }
  }

  /** Un pedido, y si ML lo rechazó por un conflicto de edición (`optimistic locking`). */
  async #send(
    portal: PortalId,
    method: 'GET' | 'POST' | 'PUT',
    path: string,
    body: object | undefined,
    accessToken: string | undefined,
  ): Promise<SentCall> {
    const { logger, tokens } = this.options;
    const token = accessToken === undefined ? await tokens.accessToken(portal) : ok(accessToken);
    if (token.isErr()) return { result: err(token.error), optimisticLock: false };
    // Toda escritura queda en la traza antes de mandarla y otra vez con su resultado (D-43), así
    // se distingue un pedido que no tuvo respuesta de una respuesta HTTP de MercadoLibre.
    const trace =
      method === 'GET' ? undefined : writeTrace(this.#attemptId(), portal, method, path, body);
    if (trace) {
      logger.info(
        { ...trace, phase: 'sending', at: this.#now().toISOString() },
        'MercadoLibre write sending',
      );
    }
    const sentRequest = await this.#request(portal, method, path, token.value, body);
    if (sentRequest.isErr()) {
      if (trace) {
        logger.warn(
          { ...trace, phase: 'no_response', at: this.#now().toISOString() },
          'MercadoLibre write without response',
        );
      }
      return { result: err(sentRequest.error), optimisticLock: false };
    }
    const response = sentRequest.value;
    const payload: unknown = await response.json().catch(() => undefined);
    if (trace) {
      logger.info(
        {
          ...trace,
          phase: 'answered',
          at: this.#now().toISOString(),
          status: response.status,
          requestId: response.headers.get('x-request-id') ?? undefined,
        },
        'MercadoLibre write answered',
      );
    }
    if (response.ok) return { result: ok(payload), optimisticLock: false };

    const detail = ErrorSchema.safeParse(payload).data;
    const causes = (detail?.cause ?? []).map((c) => c.code).filter(Boolean);
    logger.warn(
      {
        portal,
        method,
        path,
        status: response.status,
        error: detail?.error,
        message: detail?.message,
        causes,
      },
      'MercadoLibre rejected the request',
    );
    const texts = [detail?.message, detail?.error, ...(detail?.cause ?? []).map((c) => c.message)];
    const says = (pattern: RegExp): boolean =>
      texts.some((text) => text !== undefined && pattern.test(text));
    const optimisticLock = method === 'PUT' && response.status === 409 && says(OPTIMISTIC_LOCK);
    const alreadyRelisted = method === 'POST' && path.endsWith('/relist') && says(ALREADY_RELISTED);
    return { result: err(callError(detail, response.status)), optimisticLock, alreadyRelisted };
  }

  #unexpected<T>(portal: PortalId, path: string): Result<T, PortalSyncError> {
    this.options.logger.error({ portal, path }, 'Unexpected MercadoLibre response');
    return err({ type: 'PortalUnavailable' });
  }
}

/** El motivo para la ficha cuando ML ya republicó el aviso cerrado (#304). */
function alreadyRelistedReason(closedId: string): string {
  return (
    `MercadoLibre ya republicó el aviso cerrado ${closedId}, así que puede haber otro aviso de ` +
    'esta propiedad en la cuenta. Revisalo en MercadoLibre y vinculalo en vez de publicar uno nuevo.'
  );
}

/** El error del puerto para una respuesta de MercadoLibre que no fue 2xx. */
function callError(
  detail: z.infer<typeof ErrorSchema> | undefined,
  status: number,
): PortalSyncError {
  if (status === 401) return { type: 'PortalCredentialsMissing' };
  if (status === 429 || status >= 500) return { type: 'PortalUnavailable' };
  return { type: 'PortalRejected', reason: rejectionReason(detail, status) };
}

/** El estado de un aviso recién creado o encontrado que todavía no se muestra; vacío si está activo. */
function awaitingState(item: {
  readonly status?: string | null | undefined;
  readonly sub_status?: readonly string[] | null | undefined;
}): { readonly state?: CreatedListingState; readonly reason?: string } {
  const awaiting = awaitingStateOf(item);
  return awaiting === undefined ? {} : { state: awaiting.state, reason: awaiting.reason };
}

/** Pausado por ML de forma preventiva: se reactiva corrigiendo el motivo (D-38). */
function moderationPaused(item: z.infer<typeof ItemSchema>): boolean {
  return item.status === 'paused' && item.tags?.includes('moderation_penalty') === true;
}

/**
 * Lo que significa un rechazo que MercadoLibre no explica (el 402 de una cuenta sin paquete llega
 * sin cuerpo).
 */
const STATUS_REASONS: Readonly<Record<number, string>> = {
  402: 'la cuenta no tiene un paquete de publicaciones de inmuebles con cupo para este tipo de aviso',
  403: 'la cuenta no tiene permiso para publicar inmuebles',
};

/**
 * El motivo para la ficha: los mensajes de cada causa, el general de MercadoLibre o, si no explica
 * nada, lo que significa el status. El status no se muestra: queda en el log del rechazo.
 */
function rejectionReason(detail: z.infer<typeof ErrorSchema> | undefined, status: number): string {
  const messages = (detail?.cause ?? [])
    .map((c) => c.message)
    .filter((message): message is string => message !== undefined && message !== '');
  if (messages.length > 0) return `MercadoLibre rechazó el aviso: ${messages.join(' ')}`;
  const text =
    detail?.message !== undefined && detail.message !== ''
      ? detail.message
      : (STATUS_REASONS[status] ?? detail?.error);
  return text === undefined || text === ''
    ? 'MercadoLibre rechazó el aviso.'
    : `MercadoLibre rechazó el aviso: ${text.replace(/\.+$/, '')}.`;
}
