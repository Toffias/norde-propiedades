import { z } from 'zod';

export const ML_BULK_ITEM_LIMIT = 20;
export const ML_BULK_ITEMS_PATH = '/items/bulk';

/**
 * La respuesta del multiget. Un aviso que ML no deja leer (403, de otra cuenta) viene sin `body`,
 * con un `error`: en Zod 4 `z.unknown()` ya no hace opcional la clave, así que se marca opcional
 * (#321; antes, un 403 dejaba toda la lectura como "el portal no respondió").
 */
export const BulkItemsSchema = z.array(
  z.object({ id: z.string(), status_code: z.number(), body: z.unknown().optional() }),
);

// En UAT fallaron las lecturas con attributes=body.*. Pedimos el lote completo como el catálogo
// y cada consumidor valida los campos que necesita, incluido el resultado por ID.
export function bulkItemsPath(ids: readonly string[]): string {
  const query = new URLSearchParams({ ids: ids.join(',') });
  return `${ML_BULK_ITEMS_PATH}?${query.toString()}`;
}
