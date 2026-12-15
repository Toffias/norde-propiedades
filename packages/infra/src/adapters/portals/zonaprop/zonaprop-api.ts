import { err, ok, type Result } from '@norde/core/shared';
import { z } from 'zod';

import type { InfraLogger } from '../../../shared/logger';

/**
 * Si las credenciales apuntan al sandbox de Zonaprop (`api-zp-sandbox-open.navent.com`), cuyos
 * avisos no se publican en el sitio, o a producción.
 */
export function zonapropEnvironment(baseUrl: string): 'production' | 'sandbox' {
  return new URL(baseUrl).hostname.includes('sandbox') ? 'sandbox' : 'production';
}

/**
 * Una respuesta cruda de la API para soporte: su status y su cuerpo, sin el token ni las
 * credenciales. `stage: 'login'`: falló el login, así que el endpoint no se llegó a pedir; el
 * status y el cuerpo son los del login.
 */
export interface ZonapropProbeResponse {
  readonly status: number | 'unreachable';
  readonly body: unknown;
  readonly stage?: 'login';
}

/**
 * Reemplaza los secretos en cada texto del cuerpo: Open Navent repite en algunos errores el token
 * que recibió, y el login recibe el id y el secreto del integrador.
 */
function withoutSecrets(value: unknown, secrets: Readonly<Record<string, string>>): unknown {
  if (typeof value === 'string') {
    return Object.entries(secrets).reduce(
      (text, [label, secret]) => (secret === '' ? text : text.replaceAll(secret, `[${label}]`)),
      value,
    );
  }
  if (Array.isArray(value)) return value.map((item) => withoutSecrets(item, secrets));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, withoutSecrets(item, secrets)]),
    );
  }
  return value;
}

/** Las credenciales de integrador que Zonaprop (Open Navent) le dio a Norde. */
export interface ZonapropApiConfig {
  /** `https://api-zp-open.navent.com` en producción; el sandbox tiene otra URL. */
  readonly baseUrl: string;
  readonly clientId: string;
  readonly clientSecret: string;
}

export interface ZonapropApiOptions {
  /** Sin credenciales configuradas, toda llamada devuelve `not_configured`. */
  readonly config: ZonapropApiConfig | undefined;
  readonly logger: InfraLogger;
  /** Milisegundos desde epoch (el `Clock` del container). */
  readonly now: () => number;
  /** Identifica a Norde en cada pedido, como pide Open Navent. */
  readonly userAgent: string;
  readonly fetch?: typeof fetch;
}

/**
 * Lo que puede salir mal en una llamada:
 * - `not_configured`: faltan las credenciales, o Zonaprop las rechazó.
 * - `forbidden`: la cuenta no está asociada a Norde como integrador.
 * - `not_found`: no existe lo pedido.
 * - `rejected`: Zonaprop rechazó lo que se mandó (400, 409 o 422); `body` trae sus códigos de error.
 *   Se loguea siempre; `isUnlinkedAgency` reconoce la inmobiliaria desasociada de Norde.
 * - `unavailable`: Zonaprop no respondió o respondió con un error (el sandbox se apaga de noche).
 */
export type ZonapropApiError =
  | { readonly type: 'not_configured' }
  | { readonly type: 'forbidden' }
  | { readonly type: 'not_found' }
  | { readonly type: 'rejected'; readonly status: number; readonly body: unknown }
  | { readonly type: 'unavailable' };

const TokenResponseSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().int().positive(),
});

interface AccessToken {
  readonly value: string;
  readonly expiresAt: number;
}

/** Un login fallido: el error para las llamadas comunes y lo que respondió, para el soporte. */
interface LoginFailure {
  readonly error: ZonapropApiError;
  readonly response: ZonapropProbeResponse;
}

const ErrorBodySchema = z.object({
  error: z.string().optional(),
  code: z.string().optional(),
});

const RejectionBodySchema = z.object({
  code: z.string().optional(),
  error: z.string().optional(),
  message: z.string().optional(),
});

/** Zonaprop responde 409 con este mensaje cuando la inmobiliaria ya no está asociada a Norde. */
const UNLINKED_AGENCY = /no pertenece a la integraci[oó]n/i;

/**
 * Si Zonaprop rechazó el pedido porque la inmobiliaria dejó de estar asociada a Norde como
 * integrador (`409 La inmobiliaria [...] no pertenece a la integracion ...`).
 */
export function isUnlinkedAgency(error: ZonapropApiError): boolean {
  if (error.type !== 'rejected' || error.status !== 409) return false;
  const parsed = RejectionBodySchema.safeParse(error.body);
  return parsed.success && UNLINKED_AGENCY.test(parsed.data.message ?? '');
}

async function jsonOrUndefined(response: Response): Promise<unknown> {
  try {
    // `json()` devuelve `any`: se pasa como `unknown` y el conector lo valida con Zod.
    return await response.json();
  } catch {
    // Sin cuerpo JSON: el conector arma el motivo con el código HTTP.
    return undefined;
  }
}

/** El cuerpo como JSON, o su texto recortado si no lo es (un HTML del balanceador, por ejemplo). */
async function jsonOrText(response: Response): Promise<unknown> {
  const text = await response.text().catch(() => '');
  if (text === '') return undefined;
  try {
    // `JSON.parse` devuelve `any`: se pasa como `unknown` y quien lo lee lo trata como dato.
    return JSON.parse(text) as unknown;
  } catch {
    return { text: text.slice(0, 500) };
  }
}

const TIMEOUT_MS = 15_000;
/**
 * Un emprendimiento va entero en un `PUT` (todas sus unidades con sus fotos): con cien unidades,
 * Zonaprop tarda más que un aviso. Cortarlo lo marca como caído y lo vuelve a mandar entero.
 */
export const LARGE_PUT_TIMEOUT_MS = 120_000;
const REASON_MAX_LENGTH = 200;

/**
 * El motivo de un error, para el log: solo el código de error de la respuesta (`invalid_token`),
 * recortado. Nunca el mensaje: Open Navent repite ahí el token que recibió.
 */
async function errorReason(response: Response): Promise<string | undefined> {
  try {
    const parsed = ErrorBodySchema.safeParse(await response.json());
    if (!parsed.success) return undefined;
    const reason = parsed.data.error ?? parsed.data.code;
    return reason?.slice(0, REASON_MAX_LENGTH);
  } catch {
    // El cuerpo no es JSON (un HTML del balanceador, por ejemplo): no hay motivo que mostrar.
    return undefined;
  }
}

/**
 * El detalle de un rechazo, para el log: el código y, en las consultas (`GET`), el mensaje sin el
 * token y recortado. El mensaje de un `PUT` puede repetir datos del aviso: no se loguea.
 */
function rejectionDetail(
  body: unknown,
  method: 'GET' | 'PUT' | 'DELETE',
  token: string,
): { readonly code: string | undefined; readonly message: string | undefined } {
  const parsed = RejectionBodySchema.safeParse(body);
  if (!parsed.success) return { code: undefined, message: undefined };
  const code = (parsed.data.code ?? parsed.data.error)?.slice(0, REASON_MAX_LENGTH);
  const message =
    method === 'GET'
      ? parsed.data.message?.replaceAll(token, '[token]').slice(0, REASON_MAX_LENGTH)
      : undefined;
  return { code, message };
}

/** Se renueva un poco antes de que venza. */
const EXPIRY_MARGIN_MS = 5 * 60_000;

/**
 * Cliente HTTP de la API de Open Navent para Zonaprop, sin SDK. Se autentica con las credenciales
 * de integrador (`client_credentials`) y guarda el token en memoria: no es de una cuenta, así que
 * no va a la base. Si Zonaprop lo rechaza, pide otro una vez. Nunca loguea el token ni el secreto
 * (el login los manda en la URL, así que se loguea solo la ruta).
 */
export class ZonapropApi {
  readonly #fetch: typeof fetch;
  #token: AccessToken | undefined;
  #login: Promise<Result<AccessToken, LoginFailure>> | undefined;

  constructor(private readonly options: ZonapropApiOptions) {
    this.#fetch = options.fetch ?? fetch;
  }

  /** `GET` a la API. `undefined` si Zonaprop respondió sin contenido (204). */
  get<T>(path: string, schema: z.ZodType<T>): Promise<Result<T | undefined, ZonapropApiError>> {
    return this.#request('GET', path, undefined, schema, TIMEOUT_MS);
  }

  /** `PUT` con un cuerpo JSON (crear o modificar un aviso). `timeoutMs` para los cuerpos grandes. */
  put<T>(
    path: string,
    body: unknown,
    schema: z.ZodType<T>,
    options: { readonly timeoutMs?: number } = {},
  ): Promise<Result<T | undefined, ZonapropApiError>> {
    return this.#request('PUT', path, body, schema, options.timeoutMs ?? TIMEOUT_MS);
  }

  /** `PUT` de configuración: alcanza con que Zonaprop lo acepte, sin leer la respuesta. */
  async send(path: string, body: unknown): Promise<Result<void, ZonapropApiError>> {
    const result = await this.#request('PUT', path, body, null, TIMEOUT_MS);
    return result.isErr() ? err(result.error) : ok(undefined);
  }

  /**
   * Lectura de soporte: el status y el cuerpo crudos de un `GET` (o del `POST` que genera un evento
   * de prueba en el sandbox), sin el token. No valida ni interpreta la respuesta, y no loguea su
   * cuerpo. Solo falla sin credenciales; si Zonaprop no responde, el status es `unreachable`. Si
   * falla el login, devuelve su status y su cuerpo con `stage: 'login'`.
   */
  async probe(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
  ): Promise<Result<ZonapropProbeResponse, { readonly type: 'not_configured' }>> {
    const first = await this.#probeOnce(method, path, body);
    if (first.isOk() && first.value.status === 401 && first.value.stage === undefined) {
      this.#token = undefined;
      return this.#probeOnce(method, path, body);
    }
    return first;
  }

  async #probeOnce(
    method: 'GET' | 'POST',
    path: string,
    body: unknown,
  ): Promise<Result<ZonapropProbeResponse, { readonly type: 'not_configured' }>> {
    const { config } = this.options;
    if (!config) return err({ type: 'not_configured' });
    const token = await this.#accessToken();
    if (token.isErr()) return ok({ ...token.error.response, stage: 'login' });
    const url = new URL(path, config.baseUrl);
    url.searchParams.set('access_token', token.value.value);
    const response = await this.#send(url, {
      method,
      headers:
        body === undefined
          ? { Accept: 'application/json' }
          : { Accept: 'application/json', 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.isErr()) return ok({ status: 'unreachable', body: undefined });
    const { status } = response.value;
    const raw = await jsonOrText(response.value);
    return ok({ status, body: withoutSecrets(raw, { token: token.value.value }) });
  }

  /** `DELETE` (poner offline un aviso). */
  delete<T>(path: string, schema: z.ZodType<T>): Promise<Result<T | undefined, ZonapropApiError>> {
    return this.#request('DELETE', path, undefined, schema, TIMEOUT_MS);
  }

  async #request<T>(
    method: 'GET' | 'PUT' | 'DELETE',
    path: string,
    body: unknown,
    schema: z.ZodType<T> | null,
    timeoutMs: number,
  ): Promise<Result<T | undefined, ZonapropApiError>> {
    const first = await this.#authorizedRequest(method, path, body, schema, timeoutMs, false);
    if (first.isErr() && first.error.type === 'unauthorized') {
      this.#token = undefined;
      return this.#unwrapRetry(
        await this.#authorizedRequest(method, path, body, schema, timeoutMs, true),
      );
    }
    return this.#unwrapRetry(first);
  }

  #unwrapRetry<T>(
    result: Result<T, ZonapropApiError | { readonly type: 'unauthorized' }>,
  ): Result<T, ZonapropApiError> {
    if (result.isOk()) return ok(result.value);
    return err(result.error.type === 'unauthorized' ? { type: 'not_configured' } : result.error);
  }

  async #authorizedRequest<T>(
    method: 'GET' | 'PUT' | 'DELETE',
    path: string,
    body: unknown,
    /** `null`: no se lee el cuerpo de la respuesta. */
    schema: z.ZodType<T> | null,
    timeoutMs: number,
    retried: boolean,
  ): Promise<Result<T | undefined, ZonapropApiError | { readonly type: 'unauthorized' }>> {
    const { config, logger } = this.options;
    if (!config) return err({ type: 'not_configured' });
    const token = await this.#accessToken();
    if (token.isErr()) return err(token.error.error);

    const url = new URL(path, config.baseUrl);
    url.searchParams.set('access_token', token.value.value);
    const response = await this.#send(url, {
      method,
      headers:
        body === undefined
          ? { Accept: 'application/json' }
          : { Accept: 'application/json', 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      timeoutMs,
    });
    if (response.isErr()) return err(response.error);
    const { status } = response.value;
    if (status === 401) {
      if (retried) {
        const reason = await errorReason(response.value);
        logger.warn({ endpoint: url.pathname, reason }, 'Zonaprop rejected a fresh token');
      }
      return err({ type: 'unauthorized' });
    }
    if (status === 403) {
      const reason = await errorReason(response.value);
      logger.warn({ endpoint: url.pathname, method, reason }, 'Zonaprop forbade the request');
      return err({ type: 'forbidden' });
    }
    if (status === 404) return err({ type: 'not_found' });
    if (status === 204) return ok(undefined);
    if (status === 400 || status === 409 || status === 422) {
      // Zonaprop rechazó lo que se mandó: el cuerpo trae los códigos de error del aviso.
      const rejected = await jsonOrUndefined(response.value);
      logger.warn(
        {
          endpoint: url.pathname,
          method,
          status,
          ...rejectionDetail(rejected, method, token.value.value),
        },
        'Zonaprop rejected the request',
      );
      return err({ type: 'rejected', status, body: rejected });
    }
    if (!response.value.ok) {
      const reason = await errorReason(response.value);
      logger.error({ endpoint: url.pathname, status, reason }, 'Zonaprop request failed');
      return err({ type: 'unavailable' });
    }
    if (schema === null) return ok(undefined);
    return this.#parse(response.value, schema, url.pathname);
  }

  /** El token vigente, o uno nuevo. Pedidos simultáneos comparten el mismo login. */
  async #accessToken(): Promise<Result<AccessToken, LoginFailure>> {
    const token = this.#token;
    if (token && token.expiresAt - EXPIRY_MARGIN_MS > this.options.now()) return ok(token);
    this.#login ??= this.#requestToken().finally(() => {
      this.#login = undefined;
    });
    const result = await this.#login;
    if (result.isOk()) this.#token = result.value;
    return result;
  }

  async #requestToken(): Promise<Result<AccessToken, LoginFailure>> {
    const { config, logger, now } = this.options;
    if (!config) {
      return err({
        error: { type: 'not_configured' },
        response: { status: 'unreachable', body: undefined },
      });
    }
    const secrets = { secreto: config.clientSecret, integrador: config.clientId };
    const failure = async (
      error: ZonapropApiError,
      response: Response,
    ): Promise<Result<AccessToken, LoginFailure>> =>
      err({
        error,
        response: {
          status: response.status,
          body: withoutSecrets(await jsonOrText(response), secrets),
        },
      });
    const url = new URL('/v1/application/login', config.baseUrl);
    url.search = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: config.clientId,
      client_secret: config.clientSecret,
    }).toString();

    const response = await this.#send(url, {
      method: 'POST',
      headers: { Accept: 'application/json' },
    });
    if (response.isErr()) {
      return err({
        error: response.error,
        response: { status: 'unreachable', body: undefined },
      });
    }
    const { status } = response.value;
    if (status === 400 || status === 401 || status === 403) {
      logger.error(
        { endpoint: url.pathname, status },
        'Zonaprop rejected the integrator credentials',
      );
      return failure({ type: 'not_configured' }, response.value);
    }
    if (!response.value.ok) {
      logger.error({ endpoint: url.pathname, status }, 'Zonaprop login failed');
      return failure({ type: 'unavailable' }, response.value);
    }
    const body = await this.#parse(response.value, TokenResponseSchema, url.pathname);
    if (body.isErr()) {
      // El cuerpo ya se leyó al validarlo, y si es válido trae un token: no se devuelve.
      return err({ error: body.error, response: { status, body: undefined } });
    }
    return ok({
      value: body.value.access_token,
      expiresAt: now() + body.value.expires_in * 1000,
    });
  }

  async #send(
    url: URL,
    init: {
      readonly method?: string;
      readonly headers: Readonly<Record<string, string>>;
      readonly body?: string;
      readonly timeoutMs?: number;
    },
  ): Promise<Result<Response, ZonapropApiError>> {
    const { timeoutMs = TIMEOUT_MS, ...request } = init;
    try {
      const response = await this.#fetch(url, {
        ...request,
        headers: { ...request.headers, 'User-Agent': this.options.userAgent },
        signal: AbortSignal.timeout(timeoutMs),
      });
      return ok(response);
    } catch (error) {
      this.options.logger.error({ err: error, endpoint: url.pathname }, 'Zonaprop unreachable');
      return err({ type: 'unavailable' });
    }
  }

  async #parse<T>(
    response: Response,
    schema: z.ZodType<T>,
    endpoint: string,
  ): Promise<Result<T, ZonapropApiError>> {
    let body: unknown;
    try {
      body = await response.json();
    } catch (error) {
      this.options.logger.error({ err: error, endpoint }, 'Zonaprop returned invalid JSON');
      return err({ type: 'unavailable' });
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      this.options.logger.error(
        { endpoint, issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) },
        'Zonaprop returned an unexpected response',
      );
      return err({ type: 'unavailable' });
    }
    return ok(parsed.data);
  }
}
