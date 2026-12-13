import type { Result } from '../../../shared';
import type { RemoteListingState } from '../../domain/listing';
import type { PortalId } from '../../domain/portal';
import type { PortalUnavailableError } from './portal-authorizer';
import type { PortalCredentialsMissingError } from './portal-connector';

/**
 * Por qué el portal no dio una respuesta confiable de un aviso dentro de una lectura que sí
 * respondió: se lo negó a la cuenta (`forbidden`, suele ser un aviso de otra cuenta), no lo nombró
 * (`missing`), lo devolvió con un cuerpo que no se entiende (`invalid_body`), con otro ID
 * (`id_mismatch`) o con otro código (`unexpected_status`).
 */
export type UnreadListingCause =
  'forbidden' | 'missing' | 'invalid_body' | 'id_mismatch' | 'unexpected_status';

/** Lo que se leyó de una tanda de avisos. */
export interface RemoteListingStates {
  /**
   * El estado de cada aviso, por su ID en el portal. Uno en un estado transitorio (como "procesando
   * las fotos") no está: se leyó bien y queda como estaba.
   */
  readonly states: ReadonlyMap<string, RemoteListingState>;
  /** Los que el portal no informó bien, con la causa: quedan como estaban y se cuentan aparte. */
  readonly unread: ReadonlyMap<string, UnreadListingCause>;
}

/**
 * Lee cómo están los avisos en el portal (activos, pausados por moderación, vencidos), para la
 * conciliación diaria. El motivo de una pausa o un cierre viene en español, listo para mostrar.
 */
export interface PortalListingStateReader {
  states(
    portal: PortalId,
    externalIds: readonly string[],
  ): Promise<Result<RemoteListingStates, PortalUnavailableError | PortalCredentialsMissingError>>;
}
