import type { RegisterContact } from '@norde/core/clients';
import type { FindPropertyByPortalAd } from '@norde/core/portals';
import type { GetPropertyDetail, SearchLocations, SearchProperties } from '@norde/core/properties';
import type { Actor } from '@norde/core/shared';

/** Casos de uso que llaman las tools, con el actor del agente (`system:agent-ia`). */
export interface AssistantToolDeps {
  readonly actor: Actor;
  readonly siteUrl: string;
  readonly searchProperties: Pick<SearchProperties, 'execute'>;
  /** Lo que muestra la web, con las reservadas: para identificar una propiedad nombrada por la calle. */
  readonly searchListedProperties: Pick<SearchProperties, 'execute'>;
  readonly getPropertyDetail: Pick<GetPropertyDetail, 'execute'>;
  readonly findPropertyByPortalAd: Pick<FindPropertyByPortalAd, 'execute'>;
  readonly registerContact: Pick<RegisterContact, 'execute'>;
  /** Catálogo de ubicaciones: la zona de la búsqueda que queda en el contacto. */
  readonly searchLocations: Pick<SearchLocations, 'execute'>;
}

/** Un error que no debería pasar nunca (permisos mal configurados, por ejemplo). */
export class UnexpectedToolError extends Error {
  constructor(tool: string, reason: string) {
    super(`${tool}: ${reason}`);
    this.name = 'UnexpectedToolError';
  }
}
