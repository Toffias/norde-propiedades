import type {
  PortalCredit,
  PortalCreditsError,
  PortalId,
  PortalListingStateReader,
  PortalListingStats,
  PortalListingStatsReader,
  PortalPackage,
  PortalPackageContent,
  PortalPackageReader,
  RemoteListingState,
  RemoteListingOfOtherAccountError,
  RemoteListingStates,
  UnreadListingCause,
} from '@norde/core/portals';
import { err, ok, type Result } from '@norde/core/shared';
import { z } from 'zod';

import {
  BulkItemsSchema,
  ML_BULK_ITEM_LIMIT,
  ML_BULK_ITEMS_PATH,
  bulkItemsPath,
} from './mercadolibre-bulk-items';
import {
  ItemStateDetailsSchema,
  downloadingPictures,
  moderationMessage,
  awaitingStateOf,
  itemStateDetails,
} from './mercadolibre-item-state';
import { ML_PLANS } from './mercadolibre-listing';
import {
  MercadoLibreReads,
  type MercadoLibreReadError as ReadError,
  type MercadoLibreReadsOptions,
} from './mercadolibre-reads';

export type MercadoLibreAccountReaderOptions = MercadoLibreReadsOptions;

const ItemSchema = ItemStateDetailsSchema;
type Item = z.infer<typeof ItemSchema>;

const PACKAGE_CONTENTS: readonly PortalPackageContent[] = [
  'publications',
  'upgrades',
  'developments',
];

const PackagesSchema = z.array(
  z
    .object({
      id: z.union([z.string(), z.number()]).transform(String),
      description: z.string().nullish(),
      package_content: z.string(),
      package_type: z.string().nullish(),
      status: z.string(),
      date_expires: z.string().nullish(),
      listing_details: z
        .array(
          z
            .object({
              listing_type_id: z.string(),
              available_listings: z.number().nullish(),
              used_listings: z.number().nullish(),
              remaining_listings: z.number().nullish(),
            })
            .loose(),
        )
        .nullish(),
    })
    .loose(),
);

/**
 * El cupo por plan de ML a partir de los paquetes activos de publicaciones y de destaques. Un
 * detalle sin cantidades (o un paquete `unlimited`) no tiene cupo: el plan queda ilimitado.
 */
export function planCredits(packs: z.infer<typeof PackagesSchema>): readonly PortalCredit[] {
  return ML_PLANS.map((plan): PortalCredit => {
    let available = 0;
    let contracted = 0;
    let unlimited = false;
    for (const pack of packs) {
      if (pack.status !== 'active') continue;
      if (pack.package_content !== 'publications' && pack.package_content !== 'upgrades') continue;
      for (const detail of pack.listing_details ?? []) {
        if (detail.listing_type_id !== plan) continue;
        const total = detail.available_listings;
        const remaining = detail.remaining_listings;
        if (
          pack.package_type === 'unlimited' ||
          total === null ||
          total === undefined ||
          remaining === null ||
          remaining === undefined
        ) {
          unlimited = true;
          continue;
        }
        available += remaining;
        contracted += total;
      }
    }
    return { plan, available, unlimited, contracted, publishes: 'property' };
  });
}

/** Las visitas de toda la vida de los avisos (`/visits/items?ids=`): `{ "MLA…": 98 }`. */
const TotalVisitsSchema = z.record(z.string(), z.number().int().nonnegative());
/** Las visitas de un aviso en un rango (`/items/visits`): ML lo da como objeto o como lista. */
const RangeVisitsSchema = z.union([
  z.object({ total_visits: z.number().int().nonnegative() }).loose(),
  z.array(z.object({ total_visits: z.number().int().nonnegative() }).loose()).length(1),
]);
/** Los contactos de un aviso en un rango (preguntas, teléfono, WhatsApp): `{ "total": 9 }`. */
const ContactsSchema = z.object({ total: z.number().int().nonnegative() }).loose();
/** Las métricas de contactos de un aviso, en `/items/{id}/contacts/{metric}`. */
const CONTACT_METRICS = ['questions', 'phone_views', 'whatsapp'] as const;

const DAY_MS = 24 * 60 * 60 * 1000;

/** `AAAA-MM-DD`, como pide ML en `date_from` y `date_to`. */
function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Por qué una entrada de `/items/bulk` no es una respuesta confiable del aviso pedido, o nada si lo
 * es (un 200 con el mismo ID; el cuerpo se valida aparte). El 404 explícito se resuelve antes.
 */
function unreadCause(
  statusCode: number | undefined,
  bodyId: string | undefined,
  requestedId: string,
): UnreadListingCause | undefined {
  if (statusCode === undefined) return 'missing';
  if (statusCode === 403) return 'forbidden';
  if (statusCode !== 200) return 'unexpected_status';
  if (bodyId === undefined) return 'invalid_body';
  if (bodyId !== requestedId) return 'id_mismatch';
  return undefined;
}

const NOT_FOUND = 'El aviso ya no existe en MercadoLibre.';
const CLOSED_REASONS: Readonly<Record<string, string>> = {
  expired: 'MercadoLibre venció el aviso: terminó su vigencia.',
  deleted: 'El aviso se borró en MercadoLibre.',
  suspended: 'MercadoLibre dio de baja el aviso por moderación.',
  banned: 'MercadoLibre dio de baja el aviso por moderación.',
  forbidden: 'MercadoLibre dio de baja el aviso por moderación.',
};
const CLOSED = 'El aviso se cerró en MercadoLibre.';
const PAUSED_IN_PORTAL =
  'Se pausó desde MercadoLibre. Si tiene que seguir publicado, sincronizalo desde la ficha.';
/** Los estados en que MercadoLibre modera el aviso: el motivo se lee de su última moderación. */
const MODERATED = {
  paused: 'MercadoLibre pausó el aviso',
  under_review: 'MercadoLibre está revisando el aviso',
  inactive: 'MercadoLibre inactivó el aviso',
} as const;
/** Cuánto vale una lectura de estadísticas, y cuántas se guardan. */
/** Las estadísticas: además, un aviso de otra cuenta (ML niega todo con 403). */
type StatsError = ReadError | RemoteListingOfOtherAccountError;

const STATS_CACHE_MS = 5 * 60 * 1000;
const STATS_CACHE_SIZE = 500;

/**
 * Lecturas de una cuenta de MercadoLibre que no son la publicación en sí: cómo están los avisos
 * (para la conciliación), el cupo de los paquetes de inmuebles y las visitas y contactos de cada
 * aviso. Por HTTP y sin SDK, con el token de la cuenta. Nunca loguea tokens.
 */
export class MercadoLibreAccountReader
  implements PortalListingStateReader, PortalPackageReader, PortalListingStatsReader
{
  readonly #api: MercadoLibreReads;
  /** Las estadísticas leídas hace poco, por portal, aviso y días: cada una son cinco llamadas a ML. */
  readonly #recentStats = new Map<
    string,
    { readonly at: number; readonly stats: PortalListingStats }
  >();

  constructor(private readonly options: MercadoLibreAccountReaderOptions) {
    this.#api = new MercadoLibreReads(options);
  }

  /** Control posalta. No se consultan moderaciones y un 404 temprano no confirma una baja. */
  async createdState(
    externalAccountId: string,
    externalId: string,
  ): Promise<Result<RemoteListingState | undefined, ReadError>> {
    const portal = 'mercadolibre';
    const path = '/items/' + encodeURIComponent(externalId);
    const read = await this.#api.get(portal, path);
    if (read.isErr()) return err(read.error);
    const item = ItemSchema.safeParse(read.value);
    if (
      !item.success ||
      item.data.id !== externalId ||
      String(item.data.seller_id) !== externalAccountId
    ) {
      return this.#api.unexpected(portal, path);
    }
    this.options.logger.info(
      { portal, ...itemStateDetails(item.data) },
      'MercadoLibre listing checked after creation',
    );
    if (item.data.status !== 'active' && item.data.status !== 'closed') return ok(undefined);
    return this.#stateOf(portal, item.data);
  }

  async states(
    portal: PortalId,
    externalIds: readonly string[],
  ): Promise<Result<RemoteListingStates, ReadError>> {
    const states = new Map<string, RemoteListingState>();
    const unread = new Map<string, UnreadListingCause>();
    for (let i = 0; i < externalIds.length; i += ML_BULK_ITEM_LIMIT) {
      const ids = externalIds.slice(i, i + ML_BULK_ITEM_LIMIT);
      // Las notificaciones de un solo aviso se resuelven con la misma lectura que el diagnóstico.
      const read =
        externalIds.length === 1
          ? await this.#single(portal, externalIds[0] ?? '')
          : await this.#api.get(portal, bulkItemsPath(ids));
      if (read.isErr()) return err(read.error);
      const parsed = BulkItemsSchema.safeParse(read.value);
      if (!parsed.success) return this.#api.unexpected(portal, ML_BULK_ITEMS_PATH);

      const byId = new Map(parsed.data.map((entry) => [entry.id, entry]));
      for (const id of ids) {
        const entry = byId.get(id);
        if (entry?.status_code === 404) {
          states.set(id, { state: 'closed', reason: NOT_FOUND });
          continue;
        }
        const body = ItemSchema.safeParse(entry?.body);
        const cause = unreadCause(entry?.status_code, body.success ? body.data.id : undefined, id);
        if (cause !== undefined || !body.success) {
          if (externalIds.length === 1) {
            return this.#api.unexpected(portal, `/items/${encodeURIComponent(id)}`);
          }
          // Un 200 de la tanda con un aviso mal informado: queda como estaba y se cuenta aparte.
          unread.set(id, cause ?? 'invalid_body');
          this.options.logger.warn(
            { portal, externalId: id, code: entry?.status_code, cause: cause ?? 'invalid_body' },
            'MercadoLibre did not report a listing',
          );
          continue;
        }
        if (body.data.status !== 'active') {
          this.options.logger.info(
            { portal, ...itemStateDetails(body.data) },
            'MercadoLibre listing not active',
          );
        } else if (externalIds.length === 1) {
          // En lecturas de un solo aviso (webhook o resync) queda trazado si llegó a estar activo.
          this.options.logger.info(
            { portal, ...itemStateDetails(body.data) },
            'MercadoLibre listing active',
          );
        }
        const state = await this.#stateOf(portal, body.data);
        if (state.isErr()) return err(state.error);
        if (state.value !== undefined) states.set(id, state.value);
      }
    }
    return ok({ states, unread });
  }

  /** Un aviso leído directo (`/items/{id}`), con la forma de una respuesta de bulk. */
  async #single(portal: PortalId, externalId: string): Promise<Result<unknown, ReadError>> {
    const read = await this.#api.get(portal, `/items/${encodeURIComponent(externalId)}`, {
      notFound: true,
    });
    if (read.isErr()) return err(read.error);
    return ok([
      { id: externalId, status_code: read.value === undefined ? 404 : 200, body: read.value },
    ]);
  }

  /** Los paquetes activos de la cuenta, tal como los informa ML. */
  async #activePacks(input: {
    readonly portal: PortalId;
    readonly externalAccountId: string;
  }): Promise<Result<z.infer<typeof PackagesSchema>, ReadError>> {
    const { portal, externalAccountId } = input;
    const path = `/users/${encodeURIComponent(externalAccountId)}/classifieds_promotion_packs`;
    const query = new URLSearchParams({ package_content: 'ALL', status: 'active' });
    const read = await this.#api.get(portal, `${path}?${query.toString()}`);
    if (read.isErr()) return err(read.error);
    const parsed = PackagesSchema.safeParse(read.value);
    if (!parsed.success) return this.#api.unexpected(portal, path);
    return ok(parsed.data);
  }

  /**
   * Lo que queda de cada plan (el tipo de aviso de ML) según los paquetes activos (ADR 0062). Se
   * listan siempre Plata, Oro y Oro Premium: un plan sin paquete queda en 0, para mostrarlo sin poder
   * elegirlo. El cupo de Oro y Oro Premium suma el de los paquetes de publicaciones (alta directa) y
   * el de los de destaques (alta en Plata y después se destaca, o el cambio de un aviso publicado).
   */
  async credits(input: {
    readonly portal: PortalId;
    readonly externalAccountId: string;
  }): Promise<Result<readonly PortalCredit[], PortalCreditsError>> {
    const packs = await this.#activePacks(input);
    if (packs.isErr()) {
      return err(
        packs.error.type === 'PortalCredentialsMissing'
          ? { type: 'PortalNotConfigured' }
          : packs.error,
      );
    }
    return ok(planCredits(packs.value));
  }

  async packages(input: {
    readonly portal: PortalId;
    readonly externalAccountId: string;
  }): Promise<Result<readonly PortalPackage[], ReadError>> {
    const packs = await this.#activePacks(input);
    if (packs.isErr()) return err(packs.error);

    return ok(
      packs.value.flatMap((pack): PortalPackage[] => {
        const content = PACKAGE_CONTENTS.find((c) => c === pack.package_content);
        if (pack.status !== 'active' || content === undefined) return [];
        const quotas = (pack.listing_details ?? []).flatMap((detail) => {
          const total = detail.available_listings;
          const remaining = detail.remaining_listings;
          // Un paquete ilimitado no informa cupo: no hay nada que contar.
          if (
            total === null ||
            total === undefined ||
            remaining === null ||
            remaining === undefined
          )
            return [];
          return [
            {
              tier: detail.listing_type_id,
              total,
              used: detail.used_listings ?? total - remaining,
              remaining,
            },
          ];
        });
        const expires = pack.date_expires ? new Date(pack.date_expires) : undefined;
        return [
          {
            id: pack.id,
            name: pack.description ?? `Paquete ${pack.id}`,
            content,
            expiresAt: expires && !Number.isNaN(expires.getTime()) ? expires : undefined,
            quotas,
          },
        ];
      }),
    );
  }

  /**
   * Las visitas y los contactos del aviso (guía "Estadísticas de interacciones en Inmuebles"): las
   * visitas de toda su vida, y las visitas, preguntas, vistas del teléfono y WhatsApp de los `days`
   * días que terminan en `endingAt`. Un aviso sin datos cuenta 0.
   */
  /**
   * Las visitas y contactos del aviso. Se guardan unos minutos: la pestaña Difusión las pide en cada
   * render, y ML las actualiza de a horas.
   */
  async stats(input: {
    readonly portal: PortalId;
    readonly externalId: string;
    readonly endingAt: Date;
    readonly days: number;
  }): Promise<Result<PortalListingStats, StatsError>> {
    const key = `${input.portal}:${input.externalId}:${String(input.days)}`;
    const now = input.endingAt.getTime();
    const cached = this.#recentStats.get(key);
    if (cached !== undefined && now - cached.at < STATS_CACHE_MS) return ok(cached.stats);
    const read = await this.#readStats(input);
    if (read.isOk()) {
      this.#recentStats.delete(key);
      this.#recentStats.set(key, { at: now, stats: read.value });
      // Map guarda el orden de inserción: la primera es la más vieja.
      const oldest = this.#recentStats.keys().next();
      if (this.#recentStats.size > STATS_CACHE_SIZE && oldest.done !== true) {
        this.#recentStats.delete(oldest.value);
      }
    }
    return read;
  }

  async #readStats(input: {
    readonly portal: PortalId;
    readonly externalId: string;
    readonly endingAt: Date;
    readonly days: number;
  }): Promise<Result<PortalListingStats, StatsError>> {
    const { portal, externalId, endingAt, days } = input;
    const id = encodeURIComponent(externalId);
    const range = new URLSearchParams({
      date_from: isoDay(new Date(endingAt.getTime() - days * DAY_MS)),
      date_to: isoDay(endingAt),
    });

    const visitsQuery = new URLSearchParams(range);
    visitsQuery.set('ids', externalId);
    const reads = [
      () =>
        this.#metric(portal, `/visits/items?ids=${id}`, (body) => {
          const totals = TotalVisitsSchema.safeParse(body);
          return totals.success ? (totals.data[externalId] ?? 0) : undefined;
        }),
      () =>
        this.#metric(portal, `/items/visits?${visitsQuery.toString()}`, (body) => {
          const inRange = RangeVisitsSchema.safeParse(body);
          if (!inRange.success) return undefined;
          return Array.isArray(inRange.data)
            ? (inRange.data[0]?.total_visits ?? 0)
            : inRange.data.total_visits;
        }),
      ...CONTACT_METRICS.map(
        (metric) => () =>
          this.#metric(portal, `/items/${id}/contacts/${metric}?${range.toString()}`, (body) => {
            const parsed = ContactsSchema.safeParse(body);
            return parsed.success ? parsed.data.total : undefined;
          }),
      ),
    ];
    // Cada métrica por separado: si ML niega una (un 403 de las visitas), las demás se muestran.
    const values: (number | null)[] = [];
    for (const read of reads) {
      const value = await read();
      if (value.isErr()) return err(value.error);
      values.push(value.value);
    }
    if (values.every((value) => value === null)) {
      // ML niega todo lo de un aviso de otra cuenta con 403: se dice eso, no que no respondió (#321).
      const item = await this.#api.probe(portal, `/items/${id}`);
      return err(
        item?.status === 403
          ? { type: 'RemoteListingOfOtherAccount' }
          : { type: 'PortalUnavailable' },
      );
    }
    const [
      totalVisits = null,
      visits = null,
      questions = null,
      phoneViews = null,
      whatsapp = null,
    ] = values;
    return ok({ totalVisits, visits, questions, phoneViews, whatsapp });
  }

  /**
   * Una métrica de las estadísticas: su cantidad, o `null` si ML no la dio (la rechazó o respondió
   * algo que no se entiende). Sin credenciales es un error: ninguna otra va a andar.
   */
  async #metric(
    portal: PortalId,
    path: string,
    read: (body: unknown) => number | undefined,
  ): Promise<Result<number | null, ReadError>> {
    const response = await this.#api.get(portal, path);
    if (response.isErr()) {
      return response.error.type === 'PortalCredentialsMissing' ? err(response.error) : ok(null);
    }
    const value = read(response.value);
    if (value === undefined) {
      this.#api.unexpected(portal, path);
      return ok(null);
    }
    return ok(value);
  }

  /** El estado del aviso para Norde (en proceso o impago incluidos); `undefined` si es desconocido. */
  async #stateOf(
    portal: PortalId,
    item: Item,
  ): Promise<Result<RemoteListingState | undefined, ReadError>> {
    const subStatus = item.sub_status ?? [];
    const tags = item.tags ?? [];
    switch (item.status) {
      case 'active':
        return ok({ state: 'active', reason: undefined });
      case 'closed': {
        const known = subStatus.map((s) => CLOSED_REASONS[s]).find((r) => r !== undefined);
        return ok({ state: 'closed', reason: known ?? CLOSED });
      }
      case 'not_yet_active':
      case 'payment_required':
        return ok(awaitingStateOf(item));
      case 'paused':
        if (downloadingPictures(subStatus)) return ok(awaitingStateOf(item));
        if (!tags.includes('moderation_penalty')) {
          return ok({ state: 'paused', reason: PAUSED_IN_PORTAL });
        }
        return this.#moderated(portal, item.id, MODERATED.paused);
      case 'under_review':
        return this.#moderated(portal, item.id, MODERATED.under_review);
      case 'inactive':
        return this.#moderated(portal, item.id, MODERATED.inactive);
      default:
        this.options.logger.warn(
          { portal, externalId: item.id, status: item.status },
          'Unknown MercadoLibre listing status',
        );
        return ok(undefined);
    }
  }

  /** Pausado por moderación, con el motivo que da MercadoLibre si lo informa. */
  async #moderated(
    portal: PortalId,
    externalId: string,
    what: string,
  ): Promise<Result<RemoteListingState, ReadError>> {
    const path = `/moderations/last_moderation/${encodeURIComponent(externalId)}-ITM`;
    const read = await this.#api.get(portal, path);
    if (read.isErr() && read.error.type === 'PortalCredentialsMissing') return err(read.error);
    const lastModeration = read.isOk() ? read.value : undefined;
    const reason = moderationMessage(what, lastModeration);
    if (lastModeration === undefined) {
      this.options.logger.warn(
        { portal, externalId },
        'MercadoLibre did not report the moderation reason',
      );
    }
    return ok({ state: 'paused', reason });
  }
}
