import type { PortalId } from '../../domain/portal';

/**
 * Contra qué ambiente del portal trabaja el panel: `sandbox` es el de pruebas (Zonaprop), que no
 * publica en el sitio, así que sus avisos no tienen página pública.
 */
export type PortalEnvironment = 'production' | 'sandbox';

/** El ambiente de cada portal, según la configuración del panel. */
export interface PortalEnvironmentReader {
  environmentOf(portal: PortalId): PortalEnvironment;
}

/** Los portales que el panel usa en su ambiente de pruebas. */
export function sandboxPortals(
  environments: PortalEnvironmentReader,
  portals: readonly PortalId[],
): PortalId[] {
  return portals.filter((portal) => environments.environmentOf(portal) === 'sandbox');
}
