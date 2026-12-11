import { z } from 'zod';

export const ML_BULK_ITEM_LIMIT = 20;
export const ML_BULK_ITEMS_PATH = '/items/bulk';

export const BulkItemsSchema = z.array(
  z.object({ id: z.string(), status_code: z.number(), body: z.unknown() }),
);

export function bulkItemsPath(ids: readonly string[], attributes?: readonly string[]): string {
  const query = new URLSearchParams({ ids: ids.join(',') });
  if (attributes !== undefined) {
    query.set('attributes', attributes.map((field) => `body.${field}`).join(','));
  }
  return `${ML_BULK_ITEMS_PATH}?${query.toString()}`;
}
