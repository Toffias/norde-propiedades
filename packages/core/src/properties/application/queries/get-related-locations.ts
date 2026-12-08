import { err, ok, type Actor, type ForbiddenError, type Result } from '../../../shared';
import { RelatedLocationsInputSchema, type RelatedLocationsInput } from '../../contracts';
import type { PropertyCatalogQuery } from '../ports/property-catalog-query';

/** Tope de ubicaciones que devuelve: el catálogo entero de una provincia entra holgado. */
export const MAX_RELATED_LOCATIONS = 5000;

export type GetRelatedLocationsError =
  ForbiddenError | { readonly type: 'InvalidInput'; readonly issues: readonly string[] };

/**
 * Las ubicaciones elegidas con sus ancestros y todo lo que tienen adentro, por ID. Sirve para cruzar
 * un filtro por zona con búsquedas guardadas: quien busca en la ciudad o en un barrio de adentro
 * también busca en esa zona.
 */
export class GetRelatedLocations {
  constructor(private readonly deps: { readonly catalog: PropertyCatalogQuery }) {}

  async execute(
    input: RelatedLocationsInput,
    actor: Actor,
  ): Promise<Result<readonly string[], GetRelatedLocationsError>> {
    if (!actor.can('properties:read')) return err({ type: 'Forbidden' });
    const parsed = RelatedLocationsInputSchema.safeParse(input);
    if (!parsed.success) {
      return err({ type: 'InvalidInput', issues: parsed.error.issues.map((i) => i.message) });
    }
    const ids = [...new Set(parsed.data.locationIds.map((id) => id.toLowerCase()))];
    return ok(await this.deps.catalog.relatedLocationIds(ids, MAX_RELATED_LOCATIONS));
  }
}
