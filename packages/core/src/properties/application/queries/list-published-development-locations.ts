import {
  err,
  ok,
  toOffsetLimit,
  toPage,
  type Actor,
  type ForbiddenError,
  type Page,
  type Result,
} from '../../../shared';
import {
  ListPublishedDevelopmentLocationsInputSchema,
  type DevelopmentLocationSummary,
  type ListPublishedDevelopmentLocationsInput,
} from '../../contracts';
import { PUBLICLY_LISTED_DEVELOPMENT_STATUSES } from '../../domain/public-development';
import type { PublishedDevelopmentQuery } from '../ports/published-development-query';

export type ListPublishedDevelopmentLocationsError =
  ForbiddenError | { readonly type: 'InvalidSearch'; readonly issues: readonly string[] };

/**
 * Los barrios y localidades que tienen emprendimientos que se están comercializando, de los que
 * más tienen a los que menos: la portada de emprendimientos de la web.
 */
export class ListPublishedDevelopmentLocations {
  constructor(private readonly deps: { readonly developments: PublishedDevelopmentQuery }) {}

  async execute(
    input: ListPublishedDevelopmentLocationsInput,
    actor: Actor,
  ): Promise<Result<Page<DevelopmentLocationSummary>, ListPublishedDevelopmentLocationsError>> {
    if (!actor.can('properties:read')) return err({ type: 'Forbidden' });

    const parsed = ListPublishedDevelopmentLocationsInputSchema.safeParse(input);
    if (!parsed.success) {
      return err({ type: 'InvalidSearch', issues: parsed.error.issues.map((i) => i.message) });
    }
    const { page, pageSize } = parsed.data;

    const slice = await this.deps.developments.locations({
      statuses: PUBLICLY_LISTED_DEVELOPMENT_STATUSES,
      ...toOffsetLimit({ page, pageSize }),
    });
    return ok(
      toPage(
        {
          items: slice.items.map((record) => ({
            id: record.locationId,
            name: record.name,
            developmentCount: record.developmentCount,
          })),
          total: slice.total,
        },
        { page, pageSize },
      ),
    );
  }
}
