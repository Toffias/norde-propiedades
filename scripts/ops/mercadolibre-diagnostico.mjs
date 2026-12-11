import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { pathToFileURL } from 'node:url';

const API = 'https://api.mercadolibre.com';
const USAGE = `Usá MERCADOLIBRE_ACCESS_TOKEN en el entorno y un ID de vendedor explícito.
  node scripts/ops/mercadolibre-diagnostico.mjs item <vendedor> <MLA...>
  node scripts/ops/mercadolibre-diagnostico.mjs validar <vendedor> <cuerpo-del-alta.json>
  node scripts/ops/mercadolibre-diagnostico.mjs fotos <vendedor> <comparacion.json>
  node scripts/ops/mercadolibre-diagnostico.mjs observar <vendedor> <MLA...> [minutos=20] [segundos=30]`;

function codes(body) {
  return {
    error: body?.error,
    causes: Array.isArray(body?.cause) ? body.cause.map(({ code, type }) => ({ code, type })) : [],
    warnings: Array.isArray(body?.warnings) ? body.warnings.map(({ code }) => code) : [],
  };
}

function responseInfo(response, body) {
  return {
    http: response.status,
    requestId: response.headers.get('x-request-id') ?? undefined,
    ...codes(body),
  };
}

async function fetchJson(fetch, token, path, body) {
  const response = await fetch(`${API}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  });
  return { response, body: await response.json().catch(() => undefined) };
}

async function photoPayload(input, context) {
  const entries = Object.entries(input ?? {});
  if (entries.length === 1) {
    const [field, value] = entries[0];
    if (typeof value === 'string' && value !== '') {
      if (field === 'picture_id') return { picture_id: value, context };
      if (field === 'picture_url' && value.startsWith('https://')) {
        return { picture_url: value, context };
      }
      if (field === 'file') {
        const mime = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png' }[
          extname(value).toLowerCase()
        ];
        if (mime !== undefined) {
          const bytes = await readFile(value);
          return { picture_url: `data:${mime};base64,${bytes.toString('base64')}`, context };
        }
      }
    }
  }
  throw new Error('Cada foto requiere picture_id, picture_url HTTPS o file JPG/PNG.');
}

async function readItem(request, sellerId, itemId) {
  if (!/^MLA\d+$/.test(itemId)) throw new Error('El ID del aviso debe ser MLA seguido de dígitos.');
  const [item, packages] = await Promise.allSettled([
    request(`/items/${itemId}`),
    request(`/users/${sellerId}/classifieds_promotion_packs?package_content=ALL&status=active`),
  ]);
  const listing = item.status === 'fulfilled' ? item.value : undefined;
  const pack = packages.status === 'fulfilled' ? packages.value : undefined;
  if (listing?.response.ok && String(listing.body?.seller_id) !== sellerId) {
    throw new Error('El aviso pertenece a otro vendedor.');
  }
  return {
    item: listing && {
      ...responseInfo(listing.response, listing.body),
      status: listing.body?.status,
      subStatus: listing.body?.sub_status,
      tags: listing.body?.tags,
      createdAt: listing.body?.date_created,
      updatedAt: listing.body?.last_updated,
      stopTime: listing.body?.stop_time,
      parentItemId: listing.body?.parent_item_id,
      automaticRelist: listing.body?.automatic_relist,
      pictureIds: listing.body?.pictures?.map(({ id }) => id),
    },
    itemNetworkError: item.status === 'rejected',
    packages: pack && {
      ...responseInfo(pack.response, pack.body),
      entries: Array.isArray(pack.body)
        ? pack.body.map(({ id, package_content, date_expires, listing_details }) => ({
            id,
            packageContent: package_content,
            expiresAt: date_expires,
            listingDetails: listing_details,
          }))
        : undefined,
    },
    packagesNetworkError: packages.status === 'rejected',
  };
}

/** Lo que se guarda de cada lectura directa del aviso: estado, motivos y fechas. */
function observation(at, read) {
  if (read.networkError) return { at, networkError: true };
  const { response, body } = read;
  return {
    at,
    http: response.status,
    requestId: response.headers.get('x-request-id') ?? undefined,
    status: body?.status,
    subStatus: body?.sub_status,
    tags: body?.tags,
    lastUpdated: body?.last_updated,
    stopTime: body?.stop_time,
    parentItemId: body?.parent_item_id,
  };
}

/** La parte de una lectura que cambia el estado: sin la hora ni el identificador del pedido. */
function stateKey({ http, networkError, status, subStatus, tags, lastUpdated, stopTime }) {
  return JSON.stringify({ http, networkError, status, subStatus, tags, lastUpdated, stopTime });
}

/**
 * Lee el aviso directo cada `intervalSeconds` durante `minutes` (D-43) y emite la primera lectura,
 * cada cambio y la última, con la hora UTC. Un pedido sin respuesta queda como `networkError`, para
 * distinguirlo de una respuesta HTTP de Mercado Libre. Solo lee: no modifica el aviso.
 */
export async function observe(request, itemId, options) {
  const { minutes, intervalSeconds, now, sleep, emit } = options;
  const until = now().getTime() + minutes * 60_000;
  let previous;
  let last;
  let reads = 0;
  for (;;) {
    const read = await request(`/items/${itemId}`).then(
      (value) => value,
      () => ({ networkError: true }),
    );
    reads += 1;
    last = observation(now().toISOString(), read);
    const key = stateKey(last);
    if (key !== previous) emit({ ...last, change: previous === undefined ? 'first' : 'changed' });
    previous = key;
    if (now().getTime() + intervalSeconds * 1000 > until) break;
    await sleep(intervalSeconds * 1000);
  }
  emit({ ...last, change: 'last', reads });
  return { itemId, reads, last };
}

async function diagnosePhotos(request, input) {
  const { category_id, title, picture_type = 'thumbnail', withWatermark, withoutWatermark } = input;
  if (!/^MLA\d+$/.test(category_id) || !['thumbnail', 'other'].includes(picture_type)) {
    throw new Error('Indicá una categoría MLA y picture_type thumbnail u other.');
  }
  const context = { category_id, title, picture_type };
  const pair = await Promise.all([
    photoPayload(withWatermark, context),
    photoPayload(withoutWatermark, context),
  ]);
  const [marked, clean] = await Promise.all(
    pair.map(async (photo) => {
      const { response, body } = await request('/moderations/pictures/diagnostic', photo);
      return {
        ...responseInfo(response, body),
        diagnosisId: body?.id,
        diagnostics: body?.diagnostics?.map(({ picture_type, action, detections }) => ({
          pictureType: picture_type,
          action,
          detections: detections?.map(({ name }) => name),
        })),
      };
    }),
  );
  return { withWatermark: marked, withoutWatermark: clean };
}

export async function diagnose(
  [command, sellerId, argument, ...extra],
  { fetch, token, now = () => new Date(), sleep = defaultSleep, emit = ignoreLine },
) {
  const [minutes = 20, intervalSeconds = 30] = extra.map(Number);
  if (
    !['item', 'validar', 'fotos', 'observar'].includes(command) ||
    !/^\d+$/.test(sellerId) ||
    argument === undefined ||
    (command === 'observar' ? extra.length > 2 : extra.length > 0) ||
    !(minutes > 0 && minutes <= 240) ||
    !(intervalSeconds >= 5 && intervalSeconds <= 600) ||
    !token?.trim()
  ) {
    throw new Error(USAGE);
  }

  const request = (path, body) => fetchJson(fetch, token.trim(), path, body);
  const me = await request('/users/me');
  if (!me.response.ok || String(me.body?.id) !== sellerId || me.body?.site_id !== 'MLA') {
    throw new Error(
      `OAuth no corresponde al vendedor MLA solicitado (HTTP ${me.response.status}).`,
    );
  }
  if (command === 'item') return readItem(request, sellerId, argument);
  if (command === 'observar') {
    if (!/^MLA\d+$/.test(argument))
      throw new Error('El ID del aviso debe ser MLA seguido de dígitos.');
    const first = await request(`/items/${argument}`);
    if (first.response.ok && String(first.body?.seller_id) !== sellerId) {
      throw new Error('El aviso pertenece a otro vendedor.');
    }
    return observe(request, argument, { minutes, intervalSeconds, now, sleep, emit });
  }

  const input = JSON.parse(await readFile(argument, 'utf8'));
  if (command === 'fotos') return diagnosePhotos(request, input);
  const { response, body } = await request('/items/validate', input);
  return responseInfo(response, body);
}

/** Sin `emit`, las lecturas intermedias no se muestran: queda el resultado final. */
function ignoreLine() {
  return undefined;
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await diagnose(process.argv.slice(2), {
      fetch: globalThis.fetch,
      token: process.env.MERCADOLIBRE_ACCESS_TOKEN,
      // Una línea JSON por lectura relevante, para seguirla mientras corre.
      emit: (line) => console.log(JSON.stringify(line)),
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(
      error instanceof SyntaxError ? 'El archivo no contiene JSON válido.' : error.message,
    );
    process.exitCode = 1;
  }
}
