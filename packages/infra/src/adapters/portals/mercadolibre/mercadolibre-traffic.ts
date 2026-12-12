import type { InfraLogger } from '../../../shared/logger';

export interface MercadoLibreExchange {
  readonly occurredAt: Date;
  readonly direction: 'api' | 'webhook';
  readonly method: string;
  readonly path: string;
  readonly status: number | null;
  readonly durationMs: number;
  readonly requestId: string | null;
  readonly references: string;
  readonly request: string;
  readonly response: string;
}

const HIDDEN = '[oculto]';
const LIMIT = 48_000;
const OMITTED = '[contenido recortado]';
// Nunca conservar headers, URLs de fotos firmadas, credenciales ni datos de compradores.
// Los campos nuevos se ocultan hasta revisar qué contienen.
const allowed = new Set(
  `id item_id site_id seller_id category_id domain_id title status status_code sub_status tags
 listing_type_id buying_mode condition channels catalog_listing official_store_id seller_custom_field parent_item_id
 available_quantity initial_quantity sold_quantity health price currency_id date_created start_time stop_time end_time
 expiration_time last_updated attributes value_id value_name value_struct unit number pictures size max_size
 variations attribute_combinations picture_ids sale_terms description plain_text body results paging total limit offset
 cause causes code message error errors warnings references type department_id location city state country neighborhood
 package_id package_content listing_details remaining_listings available_listings used_listings date_expires
 topic attempts sent resource application_id user_id received request_id reason action actions moderation_status
 query date_from date_to sku seller_sku ids search_type api_version grant_type expires_in`.split(
    /\s+/,
  ),
);
const queryFields = new Set(
  'ids sku seller_sku offset limit status date_from date_to api_version package_content category_id listing_type_id attributes search_type'.split(
    ' ',
  ),
);
const refPattern =
  /\b(?:ML[A-Z]\d{5,}|[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}|[A-Z]{1,5}\d{4,})\b/gi;

function cleanText(value: string): string {
  return (
    value
      .slice(0, 6000)
      .replace(/\0/g, '')
      .replace(/(?:bearer\s+|APP_USR-|TG-)[^\s"']+/gi, HIDDEN)
      .replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+|(?:\+?\d[\s().-]*){8,}/gi, HIDDEN) +
    (value.length > 6000 ? OMITTED : '')
  );
}

// Permite contrastar la separación entre país, área y número sin exponer el contacto.
function contactShape(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return HIDDEN;
  const fields = [
    'country_code',
    'country_code2',
    'area_code',
    'area_code2',
    'phone',
    'phone2',
    'email',
    'contact',
    'webpage',
  ];
  return Object.fromEntries(
    Object.entries(value)
      .filter(([k]) => fields.includes(k))
      .map(([k, v]) => {
        if (typeof v !== 'string' || !v) return [k, null];
        if (k.startsWith('country_code') && /^\+?\d{1,3}$/.test(v)) return [k, v];
        return [k, HIDDEN];
      }),
  );
}

function redact(value: unknown, key = '', depth = 0): unknown {
  if (depth > 9) return OMITTED;
  if (Array.isArray(value)) {
    const entries = value.slice(0, 150).map((v) => redact(v, key, depth + 1));
    if (value.length > 150) entries.push(OMITTED);
    return entries;
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .slice(0, 180)
        .map(([field, v]) => [
          field.slice(0, 80),
          field === 'seller_contact'
            ? contactShape(v)
            : allowed.has(field)
              ? redact(v, field, depth + 1)
              : HIDDEN,
        ]),
    );
  }
  if (typeof value !== 'string') return value;
  if (key === 'resource') return /^\/items\/ML[A-Z]\d+$/.test(value) ? value : HIDDEN;
  if (/^ML[A-Z]\d{5,}$/.test(value) || (key === 'value_name' && /^[A-Z]{1,5}\d{4,12}$/.test(value)))
    return value;
  if (
    /^(?:id|item_id|seller_custom_field|ids|sku|seller_sku|request_id|user_id|application_id|seller_id|picture_ids|date_created|last_updated|start_time|stop_time|expiration_time|end_time|sent|date_from|date_to)$/.test(
      key,
    )
  ) {
    return /^[a-zA-Z0-9.,_:+-]{1,600}$/.test(value) ? value : HIDDEN;
  }
  return key ? cleanText(value) : HIDDEN;
}

function privateEndpoint(path: string): boolean {
  return (
    path.includes('/oauth/') ||
    /\/(?:leads|questions|quotations|contacts)(?:\/|$)/.test(path) ||
    path === '/users/me'
  );
}

function preview(body: unknown): string {
  if (body === undefined) return '';
  const json = JSON.stringify(redact(body), null, 2);
  return json.length > LIMIT ? json.slice(0, LIMIT) + '\n' + OMITTED : json;
}

function parseBody(text: string): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { message: 'Cuerpo no JSON omitido' };
  }
}

/** Lee una copia con límite incluso si la transferencia no trae Content-Length. */
async function readCopy(response: Response): Promise<unknown> {
  if (!response.body) return undefined;
  const stream: ReadableStream<Uint8Array> | null = response.clone().body;
  const reader = stream?.getReader();
  if (!reader) return undefined;
  const decoder = new TextDecoder();
  let bytes = 0;
  let content = '';
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    bytes += chunk.value.byteLength;
    if (bytes > 1_500_000) {
      void reader.cancel().catch(() => undefined);
      return { message: OMITTED };
    }
    content += decoder.decode(chunk.value, { stream: true });
  }
  return parseBody(content + decoder.decode());
}

type Save = (row: MercadoLibreExchange) => Promise<void>;

/** El registro nunca cambia el resultado de una operación ni espera una conexión del pool
 * que podría estar ocupada por la propia transacción de publicación. */
export function createMercadoLibreTraffic(
  save: Save,
  logger: InfraLogger,
  transport: typeof fetch = fetch,
) {
  let pending = 0;
  function capture(
    direction: MercadoLibreExchange['direction'],
    started: number,
    method: string,
    url: URL,
    body: unknown,
    response?: Response,
  ) {
    if (pending >= 64) {
      logger.warn({ direction }, 'MercadoLibre traffic buffer full');
      return;
    }
    pending++;
    const durationMs = Date.now() - started;
    async function record() {
      const path = url.pathname;
      const query = Object.fromEntries([...url.searchParams].filter(([k]) => queryFields.has(k)));
      const sensitive = privateEndpoint(path);
      const request = sensitive
        ? HIDDEN
        : Object.keys(query).length
          ? preview({ query, body })
          : preview(body);
      const requestId = response?.headers.get('x-request-id') ?? '';
      let reply: string;
      if (!response) reply = 'Sin respuesta del servidor';
      else if (sensitive) reply = HIDDEN;
      else {
        try {
          reply = preview(await readCopy(response));
        } catch {
          reply = 'No se pudo leer la copia de la respuesta';
        }
      }
      const references = [...new Set((path + ' ' + request + ' ' + reply).match(refPattern) ?? [])]
        .slice(0, 60)
        .join(' ');
      await save({
        occurredAt: new Date(started),
        direction,
        method,
        path: path.slice(0, 450),
        durationMs,
        status: response?.status ?? null,
        requestId: /^[\w-]{1,128}$/.test(requestId) ? requestId : null,
        references,
        request,
        response: reply,
      });
    }
    void record()
      .catch(() => {
        logger.warn({ direction }, 'MercadoLibre traffic capture failed');
      })
      .finally(() => {
        pending--;
      });
  }

  const tracedFetch: typeof fetch = async (input, init) => {
    const started = Date.now();
    let response: Response | undefined;
    try {
      response = await transport(input, init);
      return response;
    } finally {
      try {
        const url = new URL(input instanceof Request ? input.url : input.toString());
        const body = typeof init?.body === 'string' ? parseBody(init.body) : undefined;
        capture(
          'api',
          started,
          init?.method ?? (input instanceof Request ? input.method : 'GET'),
          url,
          body,
          response,
        );
      } catch {
        logger.warn({}, 'MercadoLibre traffic capture failed');
      }
    }
  };
  return {
    fetch: tracedFetch,
    webhook: (started: number, body: unknown, response?: Response) => {
      capture(
        'webhook',
        started,
        'POST',
        new URL('https://localhost/api/webhooks/portals/mercadolibre'),
        body,
        response,
      );
    },
  };
}
