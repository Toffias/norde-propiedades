import type { Result } from '../../../shared';
import type { PortalId } from '../../domain/portal';
import type { PortalUnavailableError } from './portal-authorizer';
import type { PortalCredentialsMissingError } from './portal-connector';
import type { RemoteListingOfOtherAccountError } from './portal-listing-catalog';

/**
 * Lo que la gente hizo con un aviso en el portal: visitas y contactos de los últimos días, y las
 * visitas de toda su vida. Son cantidades: quién contactó entra por la bandeja de consultas. Cada
 * una se lee por separado: la que el portal no da (por ejemplo, un 403 de las visitas) es `null` y
 * las demás se muestran igual.
 */
export interface PortalListingStats {
  /** Visitas desde que se publicó. */
  readonly totalVisits: number | null;
  /** Visitas en el período. */
  readonly visits: number | null;
  /** Preguntas o pedidos de contacto en el período. */
  readonly questions: number | null;
  /** Veces que vieron el teléfono en el período. */
  readonly phoneViews: number | null;
  /** Veces que fueron al WhatsApp en el período. */
  readonly whatsapp: number | null;
}

/** Las estadísticas de un aviso, leídas del portal en el momento (MercadoLibre). */
export interface PortalListingStatsReader {
  /** Las del aviso `externalId`, en los `days` días que terminan en `endingAt`. */
  stats(input: {
    readonly portal: PortalId;
    readonly externalId: string;
    readonly endingAt: Date;
    readonly days: number;
  }): Promise<
    Result<
      PortalListingStats,
      PortalUnavailableError | PortalCredentialsMissingError | RemoteListingOfOtherAccountError
    >
  >;
}
