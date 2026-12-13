import type {
  ListingOperationValue,
  ListingTypeValue,
  RequestPublicationInput,
} from '@norde/core/portals/contracts';

import { UNEXPECTED_ERROR_MESSAGE } from '../../lib/errors';

/** Un aviso online de la propiedad que publicó otro sistema (Tokko). */
export interface DuplicateListingView {
  readonly remoteId: string;
  readonly title: string;
  readonly operation: ListingOperationValue | undefined;
  readonly listingType: ListingTypeValue | undefined;
  readonly permalink: string | undefined;
  readonly paused: boolean;
}

/**
 * Lo que devuelve publicar una propiedad: como un `ActionResult`, y además los avisos que el portal
 * ya tiene online de la propiedad, para vincular uno, y si se puede publicar igual (hay avisos de
 * otro sistema o no se pudieron revisar): eso lo decide quien publica.
 */
export type PublicationResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly message: string;
      readonly duplicates: readonly DuplicateListingView[];
      readonly canPublishAnyway: boolean;
    };

export function publicationFailed(message: string): PublicationResult {
  return { ok: false, message, duplicates: [], canPublishAnyway: false };
}

/** La excepción de duplicados solo vale para la misma selección que se revisó. */
export function confirmPublication(
  checked: RequestPublicationInput | undefined,
  current: RequestPublicationInput,
): RequestPublicationInput | undefined {
  if (
    checked?.propertyId !== current.propertyId ||
    checked.portal !== current.portal ||
    checked.operation !== current.operation ||
    checked.listingType !== current.listingType ||
    checked.plan !== current.plan
  )
    return undefined;
  return { ...current, allowDuplicate: true };
}

/** Desde la ficha: corre la acción; una excepción ya quedó logueada en el servidor. */
export async function runPublication(
  action: () => Promise<PublicationResult>,
): Promise<PublicationResult> {
  try {
    return await action();
  } catch {
    return publicationFailed(UNEXPECTED_ERROR_MESSAGE);
  }
}
