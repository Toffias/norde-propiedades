import { describe, expect, it } from 'vitest';

import type { InfraLogger } from '../../../shared/logger';

import { MercadoLibreCategories } from './mercadolibre-categories';

function setup(responses: (() => Response)[]) {
  const paths: string[] = [];
  let now = 0;
  const logger: InfraLogger = {
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  };
  const categories = new MercadoLibreCategories({
    logger,
    now: () => now,
    fetch: (input) => {
      paths.push(new URL(input instanceof Request ? input.url : input.toString()).pathname);
      const next = responses.shift();
      if (!next) throw new Error('Unexpected request');
      return Promise.resolve(next());
    },
  });
  return { categories, paths, advance: (ms: number) => (now += ms) };
}

describe('MercadoLibreCategories.titleLimit', () => {
  it('reads max_title_length of the category and keeps it a day', async () => {
    const { categories, paths, advance } = setup([
      () => Response.json({ id: 'MLA401686', settings: { max_title_length: 200 } }),
      () => Response.json({ id: 'MLA401686', settings: { max_title_length: 120 } }),
    ]);

    expect(await categories.titleLimit('MLA401686')).toBe(200);
    expect(await categories.titleLimit('MLA401686')).toBe(200);
    expect(paths).toEqual(['/categories/MLA401686']);
    advance(25 * 60 * 60 * 1000);
    expect(await categories.titleLimit('MLA401686')).toBe(120);
  });

  it('has no limit when ML does not say it, fails or does not answer', async () => {
    const { categories } = setup([
      () => Response.json({ id: 'MLA1', settings: {} }),
      () => new Response(null, { status: 500 }),
      () => Response.json({ settings: { max_title_length: 'long' } }),
    ]);
    expect(await categories.titleLimit('MLA1')).toBeUndefined();
    expect(await categories.titleLimit('MLA2')).toBeUndefined();
    expect(await categories.titleLimit('MLA3')).toBeUndefined();
    expect(await categories.titleLimit('MLA4')).toBeUndefined();
  });
});
