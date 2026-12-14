import {
  PORTAL_CATALOG,
  type PortalAccountDirectory,
  type PortalCredit,
  type PortalCreditsError,
  type PortalId,
} from '@norde/core/portals';
import { err, type Result } from '@norde/core/shared';

/** Lo que da MercadoLibre: el cupo por plan; sus cuentas se conectan por OAuth, no por código. */
export interface PortalPlanCredits {
  credits(input: {
    readonly portal: PortalId;
    readonly externalAccountId: string;
  }): Promise<Result<readonly PortalCredit[], PortalCreditsError>>;
}

/**
 * Un directorio para todos los portales: los créditos por plan van al proveedor del portal (en
 * Zonaprop, sus créditos; en MercadoLibre, el cupo de cada tipo de aviso según sus paquetes). Buscar
 * una cuenta por su código es solo de Zonaprop: MercadoLibre se conecta por OAuth.
 */
export class PortalAccountDirectoriesByProvider implements PortalAccountDirectory {
  constructor(
    private readonly providers: {
      readonly zonaprop: PortalAccountDirectory;
      readonly mercadolibre: PortalPlanCredits;
    },
  ) {}

  find(input: Parameters<PortalAccountDirectory['find']>[0]) {
    if (PORTAL_CATALOG[input.portal].provider !== 'zonaprop') {
      return Promise.resolve(err({ type: 'PortalAccountNotFound' as const }));
    }
    return this.providers.zonaprop.find(input);
  }

  credits(input: Parameters<PortalAccountDirectory['credits']>[0]) {
    return PORTAL_CATALOG[input.portal].provider === 'zonaprop'
      ? this.providers.zonaprop.credits(input)
      : this.providers.mercadolibre.credits(input);
  }
}
