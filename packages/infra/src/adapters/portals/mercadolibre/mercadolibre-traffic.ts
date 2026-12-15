import type { InfraLogger } from '../../../shared/logger';
import {
  HIDDEN,
  cleanText,
  createPortalTraffic,
  redact,
  type PortalTrafficPolicy,
  type SavePortalExchange,
} from '../portal-traffic';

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

function text(key: string, value: string): string {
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

const policy: PortalTrafficPolicy = {
  name: 'MercadoLibre',
  webhookPath: '/api/webhooks/portals/mercadolibre',
  queryFields,
  isPrivate: (path) =>
    path.includes('/oauth/') ||
    /\/(?:leads|questions|quotations|contacts)(?:\/|$)/.test(path) ||
    path === '/users/me',
  redact: (body) =>
    redact(body, {
      text,
      field: (field, value, allow) => {
        if (field === 'seller_contact') return contactShape(value);
        return allowed.has(field) ? allow() : HIDDEN;
      },
    }),
  references: (path, bodies) => (path + ' ' + bodies).match(refPattern) ?? [],
};

export function createMercadoLibreTraffic(
  save: SavePortalExchange,
  logger: InfraLogger,
  transport: typeof fetch = fetch,
) {
  return createPortalTraffic(policy, save, logger, transport);
}
