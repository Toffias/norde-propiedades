import type { Result } from '../../../shared';
import type { ListingOwnerKind } from '../../domain/portal';
import type { PortalCredentialsMissingError } from './portal-connector';

/**
 * Una lectura de soporte: el status HTTP que dio el portal y su cuerpo, ya sin token, sin secretos
 * y sin datos personales. `unreachable`: el portal no respondió. `stage: 'login'`: falló el login,
 * así que el endpoint no se llegó a pedir; el status y el cuerpo son los del login.
 */
export interface PortalProbe {
  readonly status: number | 'unreachable';
  readonly body: unknown;
  readonly stage?: 'login';
}

/** Un aviso de Zonaprop, por su código (`codigoAviso`) y su tipo. */
export interface ZonapropAdRef {
  readonly code: string;
  readonly kind: ListingOwnerKind;
}

export interface ZonapropAdProbes extends ZonapropAdRef {
  /** Cada lectura por su nombre: el aviso, su estado, su calidad, su desempeño, sus mensajes… */
  readonly probes: Readonly<Record<string, PortalProbe>>;
}

/** Los eventos que el sandbox de Zonaprop puede generar para probar las consultas. */
export type ZonapropTestLeadEvent = 'CONTACTO' | 'CONTACTO_MENSAJE';

/** A dónde manda Zonaprop las consultas y con qué header las autoriza. */
export interface ZonapropCallbackTarget {
  readonly url: string;
  readonly headerName: string;
  readonly headerValue: string;
}

/**
 * Lecturas de soporte de la cuenta de Zonaprop, para diagnosticar la integración sin abrir el sitio
 * (el sandbox no tiene páginas públicas). Solo `sendTestLead` escribe, y solo en el sandbox.
 */
export interface ZonapropSupport {
  /** Lo que Zonaprop informa de cada aviso, endpoint por endpoint. */
  probeAds(input: {
    readonly agencyCode: string;
    readonly ads: readonly ZonapropAdRef[];
  }): Promise<Result<readonly ZonapropAdProbes[], PortalCredentialsMissingError>>;

  /** El estado de la cuenta: créditos, calidad, reputación, callbacks, asociación y contactos. */
  probeAccount(input: {
    readonly agencyCode: string;
  }): Promise<Result<Readonly<Record<string, PortalProbe>>, PortalCredentialsMissingError>>;

  /**
   * Pide al sandbox una consulta de prueba sobre el aviso, con datos de contacto ficticios. Zonaprop
   * exige la configuración de callback en el pedido, aunque la cuenta ya la tenga guardada.
   */
  sendTestLead(input: {
    readonly agencyCode: string;
    readonly code: string;
    readonly event: ZonapropTestLeadEvent;
    readonly target: ZonapropCallbackTarget;
  }): Promise<Result<PortalProbe, PortalCredentialsMissingError>>;
}
