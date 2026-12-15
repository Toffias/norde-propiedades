import type { InfraLogger } from '../../shared/logger';

export interface PortalExchange {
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

export const HIDDEN = '[oculto]';
const LIMIT = 48_000;
const OMITTED = '[contenido recortado]';

/** Un texto libre sin credenciales, links, emails ni teléfonos, y con largo máximo. */
export function cleanText(value: string): string {
  return (
    value
      .slice(0, 6000)
      .replace(/\0/g, '')
      .replace(/(?:bearer\s+|APP_USR-|TG-)[^\s"']+/gi, HIDDEN)
      .replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+|(?:\+?\d[\s().-]*){8,}/gi, HIDDEN) +
    (value.length > 6000 ? OMITTED : '')
  );
}

export interface RedactionRules {
  /** Qué queda de un campo: `allow()` sigue adentro; cualquier otro valor lo reemplaza. */
  readonly field: (field: string, value: unknown, allow: () => unknown) => unknown;
  /** Un texto de un campo permitido (`key` vacío: no pertenece a ningún campo). */
  readonly text: (key: string, value: string) => string;
}

/** Recorre el cuerpo con las reglas del portal y recorta lo muy profundo o muy largo. */
export function redact(value: unknown, rules: RedactionRules, key = '', depth = 0): unknown {
  if (depth > 9) return OMITTED;
  if (Array.isArray(value)) {
    const entries = value.slice(0, 150).map((v) => redact(v, rules, key, depth + 1));
    if (value.length > 150) entries.push(OMITTED);
    return entries;
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .slice(0, 180)
        .map(([field, v]) => [
          field.slice(0, 80),
          rules.field(field, v, () => redact(v, rules, field, depth + 1)),
        ]),
    );
  }
  return typeof value === 'string' ? rules.text(key, value) : value;
}

/** Lo propio de cada portal: qué se puede guardar y cómo se busca. */
export interface PortalTrafficPolicy {
  readonly name: string;
  readonly webhookPath: string;
  /** Los parámetros de la URL que se guardan. Los demás se descartan. */
  readonly queryFields: ReadonlySet<string>;
  /** Rutas de las que no se guarda ningún cuerpo. */
  readonly isPrivate: (path: string) => boolean;
  readonly redact: (body: unknown, direction: PortalExchange['direction']) => unknown;
  /** Los códigos e IDs por los que se busca, a partir de la ruta y los cuerpos ya depurados. */
  readonly references: (path: string, bodies: string) => readonly string[];
}

function preview(body: unknown): string {
  const json = JSON.stringify(body, null, 2);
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
async function readCopy(response: Response, secret: string | null): Promise<unknown> {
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
  const text = content + decoder.decode();
  // Un portal puede repetir en un error el token que recibió en la URL.
  return parseBody(secret ? text.replaceAll(secret, HIDDEN) : text);
}

export type SavePortalExchange = (row: PortalExchange) => Promise<void>;

/** El registro nunca cambia el resultado de una operación ni espera una conexión del pool
 * que podría estar ocupada por la propia transacción de publicación. */
export function createPortalTraffic(
  policy: PortalTrafficPolicy,
  save: SavePortalExchange,
  logger: InfraLogger,
  transport: typeof fetch,
) {
  let pending = 0;
  function capture(
    direction: PortalExchange['direction'],
    started: number,
    method: string,
    url: URL,
    body: unknown,
    response?: Response,
  ) {
    if (pending >= 64) {
      logger.warn({ direction }, `${policy.name} traffic buffer full`);
      return;
    }
    pending++;
    const durationMs = Date.now() - started;
    async function record() {
      const path = url.pathname;
      const query = Object.fromEntries(
        [...url.searchParams].filter(([k]) => policy.queryFields.has(k)),
      );
      const sensitive = policy.isPrivate(path);
      const request = sensitive
        ? HIDDEN
        : Object.keys(query).length
          ? preview(policy.redact({ query, body }, direction))
          : body === undefined
            ? ''
            : preview(policy.redact(body, direction));
      const requestId = response?.headers.get('x-request-id') ?? '';
      let reply: string;
      if (!response) reply = 'Sin respuesta del servidor';
      else if (sensitive) reply = HIDDEN;
      else {
        try {
          const copy = await readCopy(response, url.searchParams.get('access_token'));
          reply = copy === undefined ? '' : preview(policy.redact(copy, direction));
        } catch {
          reply = 'No se pudo leer la copia de la respuesta';
        }
      }
      const references = [...new Set(policy.references(path, request + ' ' + reply))]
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
        logger.warn({ direction }, `${policy.name} traffic capture failed`);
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
        logger.warn({}, `${policy.name} traffic capture failed`);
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
        new URL(policy.webhookPath, 'https://localhost'),
        body,
        response,
      );
    },
  };
}
