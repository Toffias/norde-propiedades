import type { PortalEnvironment, PortalEnvironmentReader, PortalId } from '@norde/core/portals';

import { zonapropEnvironment } from './zonaprop/zonaprop-api';

/**
 * El ambiente de cada portal según la configuración del panel: Zonaprop, por la URL de su API (el
 * sandbox tiene otra); MercadoLibre no tiene sandbox, siempre es producción.
 */
export class ConfiguredPortalEnvironments implements PortalEnvironmentReader {
  readonly #zonaprop: PortalEnvironment;

  constructor(options: { readonly zonapropBaseUrl: string | undefined }) {
    this.#zonaprop =
      options.zonapropBaseUrl === undefined
        ? 'production'
        : zonapropEnvironment(options.zonapropBaseUrl);
  }

  environmentOf(portal: PortalId): PortalEnvironment {
    return portal === 'zonaprop' ? this.#zonaprop : 'production';
  }
}
