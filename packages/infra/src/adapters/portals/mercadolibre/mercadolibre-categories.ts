import { z } from 'zod';

import type { InfraLogger } from '../../../shared/logger';

// La configuración pública de una categoría de MercadoLibre (`GET /categories/{id}`, sin token): el
// largo máximo del título (`settings.max_title_length`), que cambia por categoría (guía
// "Categorías de inmuebles"). Se guarda un día, como las ubicaciones.

const CACHE_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 10_000;

const CategorySchema = z
  .object({
    settings: z
      .object({ max_title_length: z.number().int().positive().nullish() })
      .loose()
      .nullish(),
  })
  .loose();

/** El largo máximo del título de una categoría; `undefined` si ML no lo informa o no responde. */
export interface MercadoLibreTitleLimits {
  titleLimit(categoryId: string): Promise<number | undefined>;
}

export class MercadoLibreCategories implements MercadoLibreTitleLimits {
  readonly #fetch: typeof fetch;
  readonly #baseUrl: string;
  readonly #cache = new Map<string, { readonly at: number; readonly limit: number | undefined }>();

  constructor(
    private readonly options: {
      readonly logger: InfraLogger;
      readonly now: () => number;
      readonly apiBaseUrl?: string;
      readonly fetch?: typeof fetch;
    },
  ) {
    this.#fetch = options.fetch ?? fetch;
    this.#baseUrl = options.apiBaseUrl ?? 'https://api.mercadolibre.com';
  }

  async titleLimit(categoryId: string): Promise<number | undefined> {
    const now = this.options.now();
    const cached = this.#cache.get(categoryId);
    if (cached && now - cached.at < CACHE_MS) return cached.limit;
    const path = `/categories/${encodeURIComponent(categoryId)}`;
    try {
      const response = await this.#fetch(`${this.#baseUrl}${path}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) {
        this.options.logger.warn({ path, status: response.status }, 'MercadoLibre category failed');
        return undefined;
      }
      const parsed = CategorySchema.safeParse(await response.json());
      if (!parsed.success) {
        this.options.logger.error({ path }, 'Unexpected MercadoLibre category response');
        return undefined;
      }
      const limit = parsed.data.settings?.max_title_length ?? undefined;
      this.#cache.set(categoryId, { at: now, limit });
      return limit;
    } catch (error) {
      this.options.logger.error({ err: error, path }, 'MercadoLibre category unreachable');
      return undefined;
    }
  }
}
