import { z } from 'zod';

/**
 * Los campos del ítem que explican por qué un aviso no está activo: quién o qué lo pausó o cerró y
 * cuándo. Se piden junto con el estado para dejarlos en el log (sin datos personales).
 */
export const ITEM_STATE_ATTRIBUTES = [
  'id',
  'status',
  'sub_status',
  'tags',
  'listing_type_id',
  'date_created',
  'last_updated',
  'stop_time',
] as const;

export const ItemStateDetailsSchema = z
  .object({
    id: z.string(),
    status: z.string(),
    sub_status: z.array(z.string()).nullish(),
    tags: z.array(z.string()).nullish(),
    listing_type_id: z.string().nullish(),
    date_created: z.string().nullish(),
    last_updated: z.string().nullish(),
    stop_time: z.string().nullish(),
  })
  .loose();

type ItemStateDetails = z.infer<typeof ItemStateDetailsSchema>;

/** Lo que se loguea de un aviso que MercadoLibre no muestra: estado, motivos y fechas. */
export function itemStateDetails(item: ItemStateDetails) {
  return {
    externalId: item.id,
    status: item.status,
    subStatus: item.sub_status ?? [],
    tags: item.tags ?? [],
    listingType: item.listing_type_id ?? undefined,
    createdAt: item.date_created ?? undefined,
    lastUpdated: item.last_updated ?? undefined,
    stopTime: item.stop_time ?? undefined,
  };
}
