import type {
  PortalCredentialsMissingError,
  PortalId,
  PortalUnavailableError,
} from '@norde/core/portals';
import { err, ok, type Result } from '@norde/core/shared';

import type { InfraLogger } from '../../../shared/logger';

import type { MercadoLibreAccessTokens } from './mercadolibre-portal-connector';

export interface MercadoLibreReadsOptions {
  readonly tokens: MercadoLibreAccessTokens;
  readonly logger: InfraLogger;
  readonly apiBaseUrl?: string;
  readonly fetch?: typeof fetch;
}

export type MercadoLibreReadError = PortalUnavailableError | PortalCredentialsMissingError;
type Probe = { readonly status: number; readonly body: unknown } | undefined;

const TIMEOUT_MS = 20_000;

/**
 * Lecturas (GET) de la API de MercadoLibre con el token de una cuenta. Un 401 pide reconectar; un
 * 5xx, un 429, otro 4xx o un error de red es "no respondió". Con `notFound`, un 404 devuelve
 * `undefined` en vez de un error. Loguea la ruta sin la query y nunca el token.
 */
export class MercadoLibreReads {
  readonly #fetch: typeof fetch;
  readonly #baseUrl: string;

  constructor(private readonly options: MercadoLibreReadsOptions) {
    this.#fetch = options.fetch ?? fetch;
    this.#baseUrl = options.apiBaseUrl ?? 'https://api.mercadolibre.com';
  }

  async get(
    portal: PortalId,
    path: string,
    accept: { readonly notFound?: boolean } = {},
  ): Promise<Result<unknown, MercadoLibreReadError>> {
    const { logger, tokens } = this.options;
    const token = await tokens.accessToken(portal);
    if (token.isErr()) return err(token.error);

    let response: Response;
    try {
      response = await this.#fetch(`${this.#baseUrl}${path}`, {
        headers: { Accept: 'application/json', Authorization: `Bearer ${token.value}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      logger.error({ err: error, portal, path: pathOnly(path) }, 'MercadoLibre unreachable');
      return err({ type: 'PortalUnavailable' });
    }
    const payload: unknown = await response.json().catch(() => undefined);
    // Reservamos undefined para un 404 explícito. Un 200 sin JSON no implica que el aviso se cerró.
    if (response.ok) return payload === undefined ? this.unexpected(portal, path) : ok(payload);
    if (response.status === 404 && accept.notFound === true) return ok(undefined);
    logger.warn(
      { portal, path: pathOnly(path), status: response.status },
      'MercadoLibre rejected a read',
    );
    return response.status === 401
      ? err({ type: 'PortalCredentialsMissing' })
      : err({ type: 'PortalUnavailable' });
  }

  /**
   * Una lectura de diagnóstico: devuelve el status y el cuerpo tal cual, también cuando MercadoLibre
   * la rechaza (para soporte importa saber si fue 403, 404 o 5xx). Sin token o sin red, `undefined`.
   */
  probe(portal: PortalId, path: string): Promise<Probe> {
    return this.#probe(portal, path);
  }

  /** Diagnostica una foto existente sin cargar fotos ni actualizar el aviso. */
  diagnosePicture(
    portal: PortalId,
    pictureId: string,
    categoryId: string,
    pictureType: 'thumbnail' | 'other',
  ): Promise<Probe> {
    return this.#probe(portal, '/moderations/pictures/diagnostic', {
      picture_id: pictureId,
      context: { category_id: categoryId, picture_type: pictureType },
    });
  }

  async #probe(portal: PortalId, path: string, input?: object): Promise<Probe> {
    const { logger, tokens } = this.options;
    const token = await tokens.accessToken(portal);
    if (token.isErr()) return undefined;
    try {
      const response = await this.#fetch(`${this.#baseUrl}${path}`, {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token.value}`,
          ...(input === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        ...(input === undefined
          ? {}
          : { method: 'POST', body: JSON.stringify(input), redirect: 'error' }),
      });
      const body: unknown = await response.json().catch(() => undefined);
      return { status: response.status, body };
    } catch (error) {
      logger.error({ err: error, portal, path: pathOnly(path) }, 'MercadoLibre unreachable');
      return undefined;
    }
  }

  /** Una respuesta que no se entiende: se loguea y se trata como "no respondió". */
  unexpected<T>(portal: PortalId, path: string): Result<T, MercadoLibreReadError> {
    this.options.logger.error({ portal, path: pathOnly(path) }, 'Unexpected MercadoLibre response');
    return err({ type: 'PortalUnavailable' });
  }
}

/** La ruta sin la query: los IDs y las fechas no aportan al log. */
function pathOnly(path: string): string {
  return path.split('?')[0] ?? path;
}
