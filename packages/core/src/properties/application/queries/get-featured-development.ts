import { err, ok, type Actor, type ForbiddenError, type Result } from '../../../shared';
import type { PublishedDevelopmentDetail } from '../../contracts';
import { PUBLICLY_LISTED_STATUSES } from '../../domain/property-status';
import {
  isDevelopmentPubliclyListed,
  PUBLICLY_LISTED_DEVELOPMENT_STATUSES,
} from '../../domain/public-development';
import type { PublishedDevelopmentQuery } from '../ports/published-development-query';
import { toPublishedDevelopmentDetail } from '../published-development-mapper';

export type GetFeaturedDevelopmentError =
  | ForbiddenError
  /** No hay destacado, o el destacado ya no se ofrece: la web no muestra la ventana. */
  | { readonly type: 'NoFeaturedDevelopment' };

/** El emprendimiento destacado en la web, para la ventana de bienvenida de la primera visita. */
export class GetFeaturedDevelopment {
  constructor(private readonly deps: { readonly developments: PublishedDevelopmentQuery }) {}

  async execute(
    _input: Record<string, never>,
    actor: Actor,
  ): Promise<Result<PublishedDevelopmentDetail, GetFeaturedDevelopmentError>> {
    if (!actor.can('properties:read')) return err({ type: 'Forbidden' });

    const record = await this.deps.developments.findFeatured(
      PUBLICLY_LISTED_DEVELOPMENT_STATUSES,
      PUBLICLY_LISTED_STATUSES,
    );
    if (!record || !isDevelopmentPubliclyListed(record)) {
      return err({ type: 'NoFeaturedDevelopment' });
    }
    return ok(toPublishedDevelopmentDetail(record));
  }
}
