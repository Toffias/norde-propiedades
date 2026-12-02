import 'server-only';

import { companyFeatures } from '../../config/env';
import { getContainer } from '../../container';
import { requireSession } from '../../lib/session';
import { allowedPaths } from './route-access';

/**
 * Las rutas del menú que puede abrir quien entra, para el menú lateral, las pestañas de "Mi
 * empresa" y adónde lleva `/mi-empresa`. La autorización la sigue decidiendo cada página.
 */
export async function loadAllowedPaths(): Promise<readonly string[]> {
  const { actor } = await requireSession();
  return allowedPaths({
    can: (permission) => actor.can(permission),
    companyFeatures: companyFeatures(),
    portalsEnabled: getContainer().portals !== undefined,
  });
}
