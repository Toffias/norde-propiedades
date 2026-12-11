import type { Result } from '../../../shared';
import type { PortalId } from '../../domain/portal';
import type { PortalUnavailableError } from './portal-authorizer';
import type { PortalCredentialsMissingError } from './portal-connector';

/** Un aviso como lo informa el portal: sus campos de estado, sin datos de contacto. */
export interface PortalItemDiagnosis {
  readonly externalId: string;
  readonly found: boolean;
  readonly item: Readonly<Record<string, unknown>> | undefined;
  readonly lastModeration: unknown;
  /**
   * Cómo terminó la lectura de la moderación: `found` (hay una), `none` (el portal dice que no tuvo)
   * o `failed` (no se pudo leer: no prueba que no haya).
   */
  readonly moderationRead: 'found' | 'none' | 'failed';
  /**
   * Otras lecturas de soporte del aviso, cada una con el status y el cuerpo que dio el portal: las
   * infracciones, los tipos de aviso disponibles, la salud y sus acciones.
   */
  readonly probes: Readonly<Record<string, unknown>>;
}

export interface PortalListingDiagnosis {
  readonly items: readonly PortalItemDiagnosis[];
  /** Los paquetes de la cuenta, tal cual los da el portal. */
  readonly packages: unknown;
  /** El estado de la cuenta para publicar (permisos, bloqueos, acción pendiente), sin datos personales. */
  readonly account: Readonly<Record<string, unknown>> | undefined;
  /**
   * Otras lecturas de soporte de la cuenta, cada una con el status y el cuerpo que dio el portal: las
   * aplicaciones con permiso sobre la cuenta, los avisos del portal al vendedor y el cupo Plata.
   */
  readonly accountProbes: Readonly<Record<string, unknown>>;
}

/**
 * Lectura de soporte de una cuenta de MercadoLibre: cómo ve el portal unos avisos y los paquetes,
 * para entender por qué cierra o pausa un aviso. Solo lee.
 */
export interface PortalListingDiagnosticsReader {
  diagnose(input: {
    readonly portal: PortalId;
    readonly externalAccountId: string;
    readonly externalIds: readonly string[];
    readonly includeSecondaryPictures?: boolean;
    readonly includeReferenceMatches?: boolean;
  }): Promise<
    Result<PortalListingDiagnosis, PortalUnavailableError | PortalCredentialsMissingError>
  >;
}
