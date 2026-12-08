import type { z } from 'zod';

import type { Currency } from './values';

/** El precio se filtra y se ordena en una sola moneda: sin moneda no hay rango ni orden por precio. */
export function checkPriceFilters(
  query: {
    readonly currency?: Currency | undefined;
    readonly minPrice?: bigint | undefined;
    readonly maxPrice?: bigint | undefined;
    readonly sort?: { readonly field: string } | undefined;
  },
  ctx: z.RefinementCtx,
): void {
  if (query.currency !== undefined) return;
  for (const field of ['minPrice', 'maxPrice'] as const) {
    if (query[field] !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'Elegí la moneda para filtrar por precio.',
        path: [field],
      });
    }
  }
  if (query.sort?.field === 'price') {
    ctx.addIssue({
      code: 'custom',
      message: 'Elegí la moneda para ordenar por precio.',
      path: ['sort'],
    });
  }
}
