import type {
  DownloadedPhoto,
  PhotoUnavailableError,
  TokkoApiDevelopment,
  TokkoApiDevelopmentPage,
  TokkoApiPage,
  TokkoApiPhoto,
  TokkoApiProperty,
  TokkoPropertySource,
  TokkoUnavailableError,
} from '@norde/core/properties';
import type { TokkoUser, TokkoUserSource, TokkoUsersUnavailableError } from '@norde/core/identity';
import { err, ok, type Result } from '@norde/core/shared';
import { z } from 'zod';

import type { InfraLogger } from '../../shared/logger';
import { readLimitedBody } from '../../shared/read-limited-body';

/** La API key de Norde en Tokko (Mi empresa → Permisos). */
export interface TokkoApiConfig {
  readonly apiKey: string;
  /** `https://www.tokkobroker.com/api/v1`; se cambia solo en los tests. */
  readonly baseUrl?: string;
}

export interface TokkoPropertyApiOptions {
  readonly config: TokkoApiConfig;
  readonly logger: InfraLogger;
  readonly fetch?: typeof fetch;
  /** Espera entre reintentos; en los tests no espera. */
  readonly sleep?: (ms: number) => Promise<void>;
}

const DEFAULT_BASE_URL = 'https://www.tokkobroker.com/api/v1';
/** Las fotos se bajan solo de acá: nunca de una URL que venga de otro lado. */
const PHOTO_HOST = 'static.tokkobroker.com';
const PAGE_TIMEOUT_MS = 60_000;
const PHOTO_TIMEOUT_MS = 30_000;
/** Lo que pesa como mucho una foto en Norde (`MAX_MEDIA_BYTES`); más no se baja. */
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
/** Cuántas redirecciones se siguen para bajar una foto (siempre dentro de `PHOTO_HOST`). */
const MAX_PHOTO_REDIRECTS = 3;
/** Esperas antes de cada reintento: Tokko a veces responde 503 por un rato. */
const RETRY_DELAYS_MS = [2_000, 5_000, 15_000];

const text = z.string().nullish();
const number = z.number().nullish();

const PhotosSchema = z
  .array(
    z.object({
      original: text,
      image: text,
      order: number,
      is_front_cover: z.boolean().nullish(),
      is_blueprint: z.boolean().nullish(),
    }),
  )
  .nullish();

// Lo que Norde lee de `/api/v1/property/` (Tokko manda mucho más). Todo puede venir vacío o null.
const PropertySchema = z.object({
  reference_code: text,
  type: z.object({ name: text }).nullish(),
  address: text,
  real_address: text,
  floor: text,
  apartment_door: text,
  location: z.object({ full_location: text }).nullish(),
  producer: z.object({ name: text }).nullish(),
  operations: z
    .array(
      z.object({
        operation_id: z.number(),
        prices: z.array(z.object({ currency: text, price: number })).nullish(),
      }),
    )
    .nullish(),
  web_price: z.boolean().nullish(),
  total_surface: text,
  surface: text,
  roofed_surface: text,
  semiroofed_surface: text,
  unroofed_surface: text,
  front_measure: text,
  depth_measure: text,
  room_amount: number,
  suite_amount: number,
  bathroom_amount: number,
  toilet_amount: number,
  parking_lot_amount: number,
  age: number,
  expenses: number,
  floors_amount: number,
  zonification: text,
  orientation: text,
  disposition: text,
  property_condition: text,
  credit_eligible: text,
  tags: z.array(z.object({ name: text })).nullish(),
  publication_title: text,
  description: text,
  description_only: text,
  geo_lat: z.union([z.string(), z.number()]).nullish(),
  geo_long: z.union([z.string(), z.number()]).nullish(),
  internal_data: z
    .object({
      internal_comments: text,
      property_owners: z
        .array(
          z.object({
            id: z.union([z.number(), z.string()]).nullish(),
            name: text,
            cellphone: text,
            phone: text,
            email: text,
          }),
        )
        .nullish(),
    })
    .nullish(),
  development: z.object({ name: text, reference_code: text }).nullish(),
  photos: PhotosSchema,
});
type RawProperty = z.infer<typeof PropertySchema>;

// Lo que Norde lee de `/api/v1/development/`. Los usuarios a cargo traen sus datos de contacto: solo
// se lee el nombre.
const DevelopmentSchema = z.object({
  reference_code: text,
  name: text,
  type: z.object({ code: text }).nullish(),
  address: text,
  location: z.object({ full_location: text }).nullish(),
  construction_status: number,
  construction_date: text,
  display_on_web: z.boolean().nullish(),
  publication_title: text,
  description: text,
  financing_details: text,
  geo_lat: z.union([z.string(), z.number()]).nullish(),
  geo_long: z.union([z.string(), z.number()]).nullish(),
  users_in_charge: z.object({ name: text }).nullish(),
  photos: PhotosSchema,
});
type RawDevelopment = z.infer<typeof DevelopmentSchema>;

// Los links `next` y `previous` de `meta` llevan la API key: no se leen ni se loguean.
const PageSchema = z.object({
  meta: z.object({ total_count: z.number().int().min(0) }),
  objects: z.array(z.unknown()),
});

// Un usuario de Norde en Tokko: el de `/user/` y el agente de cada contacto tienen la misma forma.
// Los contactos traen muchos datos personales: solo se lee su agente.
const UserSchema = z.object({
  id: z.union([z.number(), z.string()]),
  name: text,
  email: text,
  cellphone: text,
  phone: text,
});
const ContactAgentSchema = z.object({ agent: UserSchema.nullish() });

/** Tokko devuelve como mucho 50 por página, aunque se pidan más. */
const MAX_PAGE = 50;

/** Un texto sin espacios de más; vacío es "sin dato". */
function clean(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed === '' ? undefined : trimmed;
}

function coordinate(value: string | number | null | undefined): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Las fotos con su orden y portada: la original y, si no sirve, la versión web. */
function toPhotos(raw: z.infer<typeof PhotosSchema>): TokkoApiPhoto[] {
  return (raw ?? []).flatMap((photo, index) => {
    const url = clean(photo.original) ?? clean(photo.image);
    if (url === undefined) return [];
    const fallbackUrl = clean(photo.image);
    return [
      {
        url,
        fallbackUrl: fallbackUrl === url ? undefined : fallbackUrl,
        order: photo.order ?? index,
        isCover: photo.is_front_cover ?? false,
        isFloorPlan: photo.is_blueprint ?? false,
      },
    ];
  });
}

/** Un emprendimiento de Tokko en la forma del puerto, sin interpretarlo. */
function toDevelopment(raw: RawDevelopment): TokkoApiDevelopment {
  return {
    referenceCode: raw.reference_code ?? '',
    name: raw.name ?? '',
    typeCode: raw.type?.code ?? '',
    address: raw.address ?? '',
    fullLocation: raw.location?.full_location ?? '',
    constructionStatus: raw.construction_status ?? undefined,
    constructionDate: clean(raw.construction_date),
    displayOnWeb: raw.display_on_web ?? false,
    title: clean(raw.publication_title),
    description: clean(raw.description),
    financingDetails: clean(raw.financing_details),
    latitude: coordinate(raw.geo_lat),
    longitude: coordinate(raw.geo_long),
    producerName: clean(raw.users_in_charge?.name),
    photos: toPhotos(raw.photos),
  };
}

/** Una propiedad de Tokko en la forma del puerto, sin interpretarla: eso lo hace el core. */
function toProperty(raw: RawProperty): TokkoApiProperty {
  const internal = raw.internal_data;
  return {
    referenceCode: raw.reference_code ?? '',
    typeName: raw.type?.name ?? '',
    address: clean(raw.real_address) ?? raw.address ?? '',
    floor: clean(raw.floor),
    unit: clean(raw.apartment_door),
    fullLocation: raw.location?.full_location ?? '',
    producerName: clean(raw.producer?.name),
    operations: (raw.operations ?? []).map((operation) => ({
      operationId: operation.operation_id,
      prices: (operation.prices ?? []).map((price) => ({
        currency: price.currency ?? '',
        amount: price.price ?? 0,
      })),
    })),
    showPrice: raw.web_price ?? true,
    surfaceTotal: clean(raw.total_surface),
    surfaceLand: clean(raw.surface),
    surfaceCovered: clean(raw.roofed_surface),
    surfaceSemiCovered: clean(raw.semiroofed_surface),
    surfaceUncovered: clean(raw.unroofed_surface),
    front: clean(raw.front_measure),
    depth: clean(raw.depth_measure),
    rooms: raw.room_amount ?? undefined,
    bedrooms: raw.suite_amount ?? undefined,
    bathrooms: raw.bathroom_amount ?? undefined,
    toilets: raw.toilet_amount ?? undefined,
    parkingSpaces: raw.parking_lot_amount ?? undefined,
    age: raw.age ?? undefined,
    expenses: raw.expenses ?? undefined,
    floors: raw.floors_amount ?? undefined,
    zoning: clean(raw.zonification),
    orientation: clean(raw.orientation),
    disposition: clean(raw.disposition),
    condition: clean(raw.property_condition),
    creditEligible: clean(raw.credit_eligible),
    tags: (raw.tags ?? []).flatMap((tag) => {
      const name = clean(tag.name);
      return name === undefined ? [] : [{ name }];
    }),
    title: clean(raw.publication_title),
    // `description` puede traer el pie de la inmobiliaria; `description_only`, no.
    description: clean(raw.description_only) ?? clean(raw.description),
    internalComments: clean(internal?.internal_comments),
    latitude: coordinate(raw.geo_lat),
    longitude: coordinate(raw.geo_long),
    owners: (internal?.property_owners ?? []).map((owner) => ({
      tokkoId: owner.id === null || owner.id === undefined ? undefined : String(owner.id),
      name: clean(owner.name) ?? '',
      phone: clean(owner.cellphone) ?? clean(owner.phone),
      email: clean(owner.email),
    })),
    developmentCode: clean(raw.development?.reference_code),
    developmentName: clean(raw.development?.name),
    photos: toPhotos(raw.photos),
  };
}

function toUser(raw: z.infer<typeof UserSchema>): TokkoUser {
  return {
    tokkoId: String(raw.id),
    name: raw.name?.trim() ?? '',
    email: clean(raw.email),
    phone: clean(raw.cellphone) ?? clean(raw.phone),
  };
}

/**
 * Cliente de la API de Tokko (`/api/v1/`), sin SDK, para la migración de Norde: propiedades,
 * emprendimientos y usuarios. La key va en la URL, como pide Tokko: por eso nunca se loguea una URL
 * del listado, solo el estado HTTP. Reintenta unas veces si Tokko no responde o responde un error
 * del servidor.
 */
export class TokkoPropertyApi implements TokkoPropertySource, TokkoUserSource {
  readonly #fetch: typeof fetch;
  readonly #sleep: (ms: number) => Promise<void>;
  readonly #baseUrl: string;

  constructor(private readonly options: TokkoPropertyApiOptions) {
    this.#fetch = options.fetch ?? fetch;
    this.#sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.#baseUrl = (options.config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
  }

  async page(offset: number, limit: number): Promise<Result<TokkoApiPage, TokkoUnavailableError>> {
    const page = await this.#list('property', offset, limit);
    if (page.isErr()) return err(page.error);
    const properties = page.value.objects.map((object, index) => {
      const parsed = PropertySchema.safeParse(object);
      if (parsed.success) return toProperty(parsed.data);
      // Sin código ni tipo, el core la informa como un problema de esa fila y sigue con las demás.
      this.options.logger.warn(
        { position: offset + index + 1, issues: parsed.error.issues.length },
        'Tokko property has an unexpected shape',
      );
      return toProperty({});
    });
    return ok({ total: page.value.total, properties });
  }

  async developments(
    offset: number,
    limit: number,
  ): Promise<Result<TokkoApiDevelopmentPage, TokkoUnavailableError>> {
    const page = await this.#list('development', offset, limit);
    if (page.isErr()) return err(page.error);
    const developments = page.value.objects.map((object, index) => {
      const parsed = DevelopmentSchema.safeParse(object);
      if (parsed.success) return toDevelopment(parsed.data);
      this.options.logger.warn(
        { position: offset + index + 1, issues: parsed.error.issues.length },
        'Tokko development has an unexpected shape',
      );
      return toDevelopment({});
    });
    return ok({ total: page.value.total, developments });
  }

  async users(): Promise<Result<readonly TokkoUser[], TokkoUsersUnavailableError>> {
    const users: TokkoUser[] = [];
    const listed = await this.#each('user', (object) => {
      const parsed = UserSchema.safeParse(object);
      if (parsed.success) users.push(toUser(parsed.data));
    });
    return listed.isErr() ? err(listed.error) : ok(users);
  }

  async formerAgents(
    known: ReadonlySet<string>,
  ): Promise<Result<readonly TokkoUser[], TokkoUsersUnavailableError>> {
    const agents = new Map<string, TokkoUser>();
    const listed = await this.#each('contact', (object) => {
      const agent = ContactAgentSchema.safeParse(object);
      if (!agent.success || !agent.data.agent) return;
      const user = toUser(agent.data.agent);
      if (!known.has(user.tokkoId) && !agents.has(user.tokkoId)) agents.set(user.tokkoId, user);
    });
    return listed.isErr() ? err(listed.error) : ok([...agents.values()]);
  }

  /** Recorre un listado entero de a 50, avanzando por lo que Tokko devolvió. */
  async #each(
    resource: 'user' | 'contact',
    visit: (object: unknown) => void,
  ): Promise<Result<void, TokkoUnavailableError>> {
    for (let offset = 0; ;) {
      const page = await this.#list(resource, offset, MAX_PAGE);
      if (page.isErr()) return err(page.error);
      page.value.objects.forEach(visit);
      offset += page.value.objects.length;
      if (page.value.objects.length === 0 || offset >= page.value.total) return ok(undefined);
    }
  }

  /** Una página de un listado de Tokko, sin validar cada objeto. */
  async #list(
    resource: 'property' | 'development' | 'user' | 'contact',
    offset: number,
    limit: number,
  ): Promise<
    Result<{ readonly total: number; readonly objects: unknown[] }, TokkoUnavailableError>
  > {
    const url = new URL(`${this.#baseUrl}/${resource}/`);
    url.search = new URLSearchParams({
      key: this.options.config.apiKey,
      format: 'json',
      lang: 'es_ar',
      offset: String(offset),
      limit: String(limit),
    }).toString();

    const body = await this.#getJson(url);
    if (body === undefined) return err({ type: 'TokkoUnavailable' });
    const page = PageSchema.safeParse(body);
    if (!page.success) {
      this.options.logger.error({ resource, offset }, 'Tokko page has an unexpected shape');
      return err({ type: 'TokkoUnavailable' });
    }
    return ok({ total: page.data.meta.total_count, objects: page.data.objects });
  }

  async photo(rawUrl: string): Promise<Result<DownloadedPhoto, PhotoUnavailableError>> {
    let url = photoUrl(rawUrl);
    if (!url) {
      this.options.logger.warn({}, 'Tokko photo outside the Tokko servers');
      return err({ type: 'PhotoUnavailable' });
    }
    try {
      const signal = AbortSignal.timeout(PHOTO_TIMEOUT_MS);
      let response = await this.#fetch(url, { signal, redirect: 'manual' });
      // Las redirecciones se siguen a mano, y solo dentro de los servidores de Tokko.
      for (let hop = 0; isRedirect(response.status) && hop < MAX_PHOTO_REDIRECTS; hop += 1) {
        const next = photoUrl(response.headers.get('location'), url);
        await response.body?.cancel();
        if (!next) {
          this.options.logger.warn({ path: url.pathname }, 'Tokko photo redirected outside Tokko');
          return err({ type: 'PhotoUnavailable' });
        }
        url = next;
        response = await this.#fetch(url, { signal, redirect: 'manual' });
      }
      if (!response.ok) {
        await response.body?.cancel();
        this.options.logger.warn(
          { status: response.status, path: url.pathname },
          'Tokko photo not downloaded',
        );
        return err({ type: 'PhotoUnavailable' });
      }
      const bytes = await readLimitedBody(response, MAX_PHOTO_BYTES);
      const contentType = (response.headers.get('content-type') ?? '').split(';')[0]?.trim() ?? '';
      if (bytes === undefined || bytes.byteLength === 0 || contentType === '') {
        this.options.logger.warn({ path: url.pathname }, 'Tokko photo empty or too big');
        return err({ type: 'PhotoUnavailable' });
      }
      return ok({ bytes, contentType });
    } catch (error) {
      this.options.logger.warn(
        { path: url.pathname, error: error instanceof Error ? error.name : 'unknown' },
        'Tokko photo not downloaded',
      );
      return err({ type: 'PhotoUnavailable' });
    }
  }

  /** El JSON de un `GET`, con reintentos. `undefined` si Tokko no respondió bien. */
  async #getJson(url: URL): Promise<unknown> {
    for (let attempt = 0; ; attempt += 1) {
      let status: number | undefined;
      try {
        const response = await this.#fetch(url, {
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
        });
        status = response.status;
        if (response.ok) {
          // `json()` devuelve `any`: se pasa como `unknown` y se valida con Zod.
          const body: unknown = await response.json();
          return body;
        }
        // La key rechazada o un pedido mal armado no se arreglan reintentando.
        if (status < 500 && status !== 429) {
          this.options.logger.error(
            { status, path: url.pathname },
            'Tokko API rejected the request',
          );
          return undefined;
        }
      } catch (error) {
        this.options.logger.warn(
          { path: url.pathname, error: error instanceof Error ? error.name : 'unknown' },
          'Tokko API did not answer',
        );
      }
      const delay = RETRY_DELAYS_MS[attempt];
      if (delay === undefined) {
        this.options.logger.error({ status, path: url.pathname }, 'Tokko API unavailable');
        return undefined;
      }
      await this.#sleep(delay);
    }
  }
}

const isRedirect = (status: number): boolean => status >= 300 && status < 400;

/**
 * La URL de una foto si es de los servidores de Tokko (`https`, `PHOTO_HOST`, sin usuario);
 * `undefined` si no. `base` resuelve una redirección relativa.
 */
function photoUrl(raw: string | null, base?: URL): URL | undefined {
  if (!raw) return undefined;
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    // No es una URL: no hay nada que bajar.
    return undefined;
  }
  return url.protocol === 'https:' && url.hostname === PHOTO_HOST && url.username === ''
    ? url
    : undefined;
}
