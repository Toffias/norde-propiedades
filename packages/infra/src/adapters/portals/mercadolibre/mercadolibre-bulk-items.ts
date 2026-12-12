import { z } from 'zod';

export const ML_BULK_ITEM_LIMIT = 20;
export const ML_BULK_ITEMS_PATH = '/items/bulk';

export const BulkItemsSchema = z.array(
  z.object({ id: z.string(), status_code: z.number(), body: z.unknown() }),
);

// En UAT fallaron las lecturas con attributes=body.*. Pedimos el lote completo como el catálogo
// y cada consumidor valida los campos que necesita, incluido el resultado por ID.
export function bulkItemsPath(ids: readonly string[]): string {
  const query = new URLSearchParams({ ids: ids.join(',') });
  return `${ML_BULK_ITEMS_PATH}?${query.toString()}`;
}
