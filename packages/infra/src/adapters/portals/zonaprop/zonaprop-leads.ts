import type {
  PortalId,
  PortalLead,
  PortalListingCatalog,
  PortalLeadKind,
  PortalLeadNotifications,
  PortalLeadPage,
  PortalLeadSource,
  PortalNotConfiguredError,
  PortalUnavailableError,
} from '@norde/core/portals';
import { err, ok, type Result } from '@norde/core/shared';
import { z } from 'zod';

import type { InfraLogger } from '../../../shared/logger';

import type { ZonapropApi, ZonapropApiError } from './zonaprop-api';
import { unitPropertyId } from './zonaprop-development';

const MessageSchema = z.object({
  id: z.union([z.number(), z.string()]).nullish(),
  idMensaje: z.union([z.number(), z.string()]).nullish(),
  idContactoAccion: z.number().nullish(),
  codigoAviso: z.string().nullish(),
  idAvisoNavplat: z.union([z.number(), z.string()]).nullish(),
  nombre: z.string().nullish(),
  email: z.string().nullish(),
  telefono: z.string().nullish(),
  textoMensaje: z.string().nullish(),
  // El sandbox la manda como epoch (número); la documentación, como texto ISO.
  fecha: z.union([z.string(), z.number()]).nullish(),
});

type Message = z.infer<typeof MessageSchema>;

const MessagePageSchema = z.object({
  total: z.number().int().nonnegative(),
  content: z.array(MessageSchema),
});

/** Los tipos de contacto de Open Navent (`idContactoAccion`), comunes a todos los idiomas. */
const KINDS: Readonly<Record<number, PortalLeadKind>> = {
  1: 'message',
  2: 'call_me',
  3: 'visit',
  6: 'contact_data',
  10: 'whatsapp',
  12: 'appraisal',
  15: 'visit',
};

/** Las suscripciones que traen contactos: el de "ver teléfono" y el de mensaje. */
const LEAD_EVENTS = ['CONTACTO', 'CONTACTO_MENSAJE'] as const;

function blank(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed === '' ? undefined : trimmed;
}

/** `yyyyMMdd`, el formato de `fromDate`, en la fecha de Buenos Aires. */
export function fromDate(date: Date): string {
  const local = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
  return local.replaceAll('-', '');
}

/** Termina en `Z` o en un offset (`-03:00`, `-0300`). */
const HAS_OFFSET = /(?:Z|[+-]\d{2}:?\d{2})$/i;

/** Un epoch por debajo de este valor está en segundos; por encima, en milisegundos. */
const EPOCH_MILLIS_FROM = 100_000_000_000;

/**
 * `fecha`: con offset, tal cual; sin offset (`2026-10-16T12:30:00`), es hora de Buenos Aires (UTC-3
 * todo el año), no la del servidor. Un número es un epoch, en segundos o en milisegundos.
 */
export function receivedAt(value: string | number | null | undefined): Date | undefined {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return undefined;
    return new Date(value < EPOCH_MILLIS_FROM ? value * 1000 : value);
  }
  const trimmed = value?.trim();
  if (trimmed === undefined || trimmed === '') return undefined;
  const dated = trimmed.includes('T') && !HAS_OFFSET.test(trimmed) ? `${trimmed}-03:00` : trimmed;
  const parsed = new Date(dated);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

const LISTING_CODE = /^[0-9a-f]{32}$/i;

/**
 * El código del aviso como lo guarda Norde: los suyos (el ID de la publicación o de la unidad) en
 * minúsculas, por si el portal los devuelve normalizados. Los de otros sistemas, tal cual.
 */
function nordeCode(code: string | undefined): string | undefined {
  if (code === undefined) return undefined;
  if (LISTING_CODE.test(code)) return code.toLowerCase();
  if (unitPropertyId(code) !== undefined) return `U${code.slice(1).toLowerCase()}`;
  return code;
}

function isNordeCode(code: string | undefined): boolean {
  return code !== undefined && (LISTING_CODE.test(code) || unitPropertyId(code) !== undefined);
}

/** Cuántas claves internas se recuerdan: más que los avisos online de una inmobiliaria. */
const MAX_REFERENCES = 5000;

function readError(error: ZonapropApiError): PortalNotConfiguredError | PortalUnavailableError {
  return error.type === 'not_configured' || error.type === 'forbidden'
    ? { type: 'PortalNotConfigured' }
    : { type: 'PortalUnavailable' };
}

/** El ID del contacto: el del mensaje o, si no escribió, el de la acción ("ver teléfono"). */
function messageId(message: Message): string | undefined {
  const id = message.idMensaje ?? message.id;
  return id === undefined || id === null ? undefined : String(id);
}

/** Si los dos registros son de la misma persona por el mismo aviso. */
function samePerson(a: Message, b: Message): boolean {
  const email = blank(a.email)?.toLowerCase();
  const listing = a.idAvisoNavplat ?? undefined;
  return (
    email !== undefined &&
    email === blank(b.email)?.toLowerCase() &&
    listing !== undefined &&
    String(listing) === String(b.idAvisoNavplat)
  );
}

/**
 * Une las dos listas de contactos de la inmobiliaria: `all` trae cada mensaje por separado, pero a
 * veces sin el nombre; `latest` junta los de una persona por un aviso y deja solo el último. Quedan
 * todos los mensajes, con lo que les falte completado desde `latest`, y los contactos que estén solo
 * ahí.
 */
function mergeMessages(all: readonly Message[], latest: readonly Message[]): readonly Message[] {
  const ids = new Set(all.map(messageId));
  const completed = all.map((message) => {
    const id = messageId(message);
    const match =
      latest.find((m) => id !== undefined && messageId(m) === id) ??
      latest.find((m) => samePerson(message, m));
    return {
      ...message,
      nombre: blank(message.nombre) ?? match?.nombre,
      email: blank(message.email) ?? match?.email,
      telefono: blank(message.telefono) ?? match?.telefono,
    };
  });
  return [...completed, ...latest.filter((m) => !ids.has(messageId(m)))];
}

function toLead(
  message: Message,
  references: ReadonlyMap<string, string | undefined>,
): PortalLead | undefined {
  const id = messageId(message);
  if (id === undefined) return undefined;
  const code = nordeCode(blank(message.codigoAviso));
  const remoteId = remoteIdOf(message);
  return {
    externalId: id,
    kind: KINDS[message.idContactoAccion ?? 1] ?? 'other',
    receivedAt: receivedAt(message.fecha),
    name: blank(message.nombre),
    email: blank(message.email),
    phone: blank(message.telefono),
    message: blank(message.textoMensaje),
    listingCode: code,
    // Una unidad de un emprendimiento de Norde: su código es el de la propiedad.
    unitPropertyId: code === undefined ? undefined : unitPropertyId(code),
    listingReference: remoteId === undefined ? undefined : references.get(remoteId),
  };
}

/** El aviso en el portal (`idAvisoNavplat`) de un contacto que no es de un aviso de Norde. */
function remoteIdOf(message: Message): string | undefined {
  if (isNordeCode(blank(message.codigoAviso))) return undefined;
  const remoteId = message.idAvisoNavplat;
  return remoteId === undefined || remoteId === null ? undefined : String(remoteId);
}

/**
 * Los contactos de los avisos de la inmobiliaria en Zonaprop, y las suscripciones a sus avisos
 * (callbacks). Nunca loguea datos del contacto: solo cuántos llegaron.
 *
 * Se leen dos listas con la misma página: `/v2/inmobiliarias/{codigo}/mensajes` deja solo el último
 * mensaje de cada persona por aviso, y `/v1/...` los trae todos. Sin la segunda se pierde un mensaje
 * si la persona escribe otro antes de la lectura. La de `/v2` es la base: si la de `/v1` falla, los
 * contactos entran igual, y la lectura siguiente (vuelve a traer los últimos días) suma lo que falte.
 *
 * Un contacto de un aviso que Norde todavía no maneja (uno de Tokko sin vincular) trae la clave
 * interna del aviso, leída del resumen de avisos online por su `idAvisoNavplat`. Se recuerda: la
 * clave de un aviso no cambia, y cada lectura vuelve a traer los contactos de los últimos días.
 */
export class ZonapropLeads implements PortalLeadSource, PortalLeadNotifications {
  readonly #references = new Map<string, string | undefined>();

  constructor(
    private readonly deps: {
      readonly api: ZonapropApi;
      readonly catalog: Pick<PortalListingCatalog, 'online'>;
      readonly logger: InfraLogger;
    },
  ) {}

  async recent(input: {
    readonly portal: PortalId;
    readonly externalAccountId: string;
    readonly since: Date;
    readonly offset: number;
    readonly limit: number;
  }): Promise<Result<PortalLeadPage, PortalNotConfiguredError | PortalUnavailableError>> {
    if (input.portal !== 'zonaprop') return err({ type: 'PortalNotConfigured' });
    const query = new URLSearchParams({
      fromDate: fromDate(input.since),
      'pageable.page': String(Math.floor(input.offset / input.limit)),
      'pageable.size': String(input.limit),
    });
    const path = `inmobiliarias/${encodeURIComponent(input.externalAccountId)}/mensajes?${query.toString()}`;
    const latest = await this.deps.api.get(`/v2/${path}`, MessagePageSchema);
    if (latest.isErr()) return err(readError(latest.error));
    const all = await this.deps.api.get(`/v1/${path}`, MessagePageSchema);
    if (all.isErr()) {
      this.deps.logger.warn(
        { portal: input.portal, error: all.error.type },
        'Zonaprop full message list not read; only the latest message of each person',
      );
    }
    const pages = [latest.value, all.isOk() ? all.value : undefined];
    const total = Math.max(...pages.map((page) => page?.total ?? 0));
    // Las dos se paginan juntas: se sigue mientras alguna traiga la página completa.
    const read = Math.max(...pages.map((page) => page?.content.length ?? 0));
    const messages = mergeMessages(pages[1]?.content ?? [], pages[0]?.content ?? []);
    const references = await this.#referencesOf(input.externalAccountId, messages);
    if (references.isErr()) return err(references.error);
    const items = messages.flatMap((m) => {
      const lead = toLead(m, references.value);
      return lead ? [lead] : [];
    });
    this.deps.logger.info(
      { portal: input.portal, count: items.length, total },
      'Zonaprop leads read',
    );
    return ok({ items, total, read });
  }

  /** La clave interna de cada aviso ajeno de la página, del resumen de avisos online. */
  async #referencesOf(
    externalAccountId: string,
    messages: readonly Message[],
  ): Promise<
    Result<
      ReadonlyMap<string, string | undefined>,
      PortalNotConfiguredError | PortalUnavailableError
    >
  > {
    const remoteIds = new Set(messages.flatMap((m) => remoteIdOf(m) ?? []));
    for (const remoteId of remoteIds) {
      if (this.#references.has(remoteId)) continue;
      const listing = await this.deps.catalog.online({
        portal: 'zonaprop',
        externalAccountId,
        offset: 0,
        limit: 1,
        remoteId,
      });
      if (listing.isErr()) {
        // Zonaprop no informa avisos de otra cuenta: es una lectura que no se pudo hacer.
        return err(
          listing.error.type === 'RemoteListingOfOtherAccount'
            ? { type: 'PortalUnavailable' }
            : listing.error,
        );
      }
      if (this.#references.size >= MAX_REFERENCES) this.#references.clear();
      // Un aviso que ya no está online no tiene resumen: se recuerda sin clave.
      this.#references.set(remoteId, listing.value.items[0]?.reference);
    }
    return ok(this.#references);
  }

  async subscribe(input: {
    readonly portal: PortalId;
    readonly url: string;
    readonly headerName: string;
    readonly headerValue: string;
  }): Promise<Result<void, PortalNotConfiguredError | PortalUnavailableError>> {
    if (input.portal !== 'zonaprop') return err({ type: 'PortalNotConfigured' });
    const configured = await this.deps.api.send('/v1/configuracion/callbacks', {
      url: input.url,
      authorizationHeaderKey: input.headerName,
      authorizationHeaderValue: input.headerValue,
      lenguajeCallbackBody: 'ES',
    });
    if (configured.isErr()) return err(readError(configured.error));
    for (const event of LEAD_EVENTS) {
      const subscribed = await this.deps.api.send(
        `/v1/configuracion/callbacks/${event}`,
        undefined,
      );
      if (subscribed.isErr()) return err(readError(subscribed.error));
    }
    this.deps.logger.info({ portal: input.portal }, 'Zonaprop lead callbacks configured');
    return ok(undefined);
  }
}
