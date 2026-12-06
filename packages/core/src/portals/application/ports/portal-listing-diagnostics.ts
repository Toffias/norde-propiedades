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
}

export interface PortalListingDiagnosis {
  readonly items: readonly PortalItemDiagnosis[];
  /** Los paquetes de la cuenta, tal cual los da el portal. */
  readonly packages: unknown;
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
  }): Promise<
    Result<PortalListingDiagnosis, PortalUnavailableError | PortalCredentialsMissingError>
  >;
}
