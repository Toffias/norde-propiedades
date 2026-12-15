import { err, ok, type Actor, type ForbiddenError, type Result } from '../../../shared';
import {
  SendZonapropTestLeadInputSchema,
  type SendZonapropTestLeadInput,
  type ZonapropTestLeadView,
} from '../../contracts';
import type { PortalNotConnectedError } from '../../domain/portal-account';
import type { PortalAccountRepository } from '../../domain/portals.repository';
import { listingIdOf, type ListingNotFoundError } from '../listing-support';
import type { PortalCredentialsMissingError } from '../ports/portal-connector';
import type { PortalNotConfiguredError } from '../ports/portal-authorizer';
import type { PortalEnvironmentReader } from '../ports/portal-environment';
import type { PortalsUnitOfWork } from '../ports/portals-transaction';
import type { ZonapropCallbackTarget, ZonapropSupport } from '../ports/zonaprop-support';
import { parseInput, type ValidationFailedError } from '../portals-input';

/** Zonaprop está conectado a producción: ahí una consulta de prueba llegaría como real. */
export interface PortalNotSandboxError {
  readonly type: 'PortalNotSandbox';
}

/** La publicación es de otro portal, o todavía no tiene aviso en Zonaprop. */
export interface ListingNotOnZonapropError {
  readonly type: 'ListingNotOnZonaprop';
}

export type SendZonapropTestLeadError =
  | ForbiddenError
  | ValidationFailedError
  | PortalNotSandboxError
  | PortalNotConfiguredError
  | PortalNotConnectedError
  | ListingNotFoundError
  | ListingNotOnZonapropError
  | PortalCredentialsMissingError;

/**
 * Pide al sandbox de Zonaprop una consulta de prueba sobre un aviso, para probar que entra a la
 * bandeja de consultas. Solo en el sandbox: en producción se rechaza. No cambia datos del sistema
 * por sí mismo: la consulta, si llega, entra como cualquier otra (y se audita al recibirla).
 */
export class SendZonapropTestLead {
  constructor(
    private readonly deps: {
      readonly accounts: PortalAccountRepository;
      readonly uow: PortalsUnitOfWork;
      readonly support: ZonapropSupport;
      readonly environments: PortalEnvironmentReader;
      /** A dónde manda Zonaprop las consultas; sin configurar en el servidor, `undefined`. */
      readonly target: ZonapropCallbackTarget | undefined;
    },
  ) {}

  async execute(
    input: SendZonapropTestLeadInput,
    actor: Actor,
  ): Promise<Result<ZonapropTestLeadView, SendZonapropTestLeadError>> {
    if (!actor.can('portals:manage')) return err({ type: 'Forbidden' });
    const parsed = parseInput(SendZonapropTestLeadInputSchema, input);
    if (parsed.isErr()) return err(parsed.error);
    if (this.deps.environments.environmentOf('zonaprop') !== 'sandbox') {
      return err({ type: 'PortalNotSandbox' });
    }
    const { target } = this.deps;
    if (target === undefined) return err({ type: 'PortalNotConfigured' });

    const connection = (await this.deps.accounts.get('zonaprop')).toSnapshot().connection;
    if (!connection) return err({ type: 'PortalNotConnected' });

    const code = await this.#code(parsed.value.listingId, parsed.value.code);
    if (code.isErr()) return err(code.error);

    const { event } = parsed.value;
    const response = await this.deps.support.sendTestLead({
      agencyCode: connection.externalAccountId,
      code: code.value,
      event,
      target,
    });
    if (response.isErr()) return err(response.error);
    return ok({ code: code.value, event, response: response.value });
  }

  async #code(
    listingId: string | undefined,
    code: string | undefined,
  ): Promise<Result<string, ListingNotFoundError | ListingNotOnZonapropError>> {
    if (code !== undefined) return ok(code);
    const id = listingId === undefined ? undefined : listingIdOf(listingId);
    if (id === undefined) return err({ type: 'ListingNotFound' });
    const listing = await this.deps.uow.run((tx) => tx.listings.findById(id));
    if (!listing) return err({ type: 'ListingNotFound' });
    const { portal, externalId, owner } = listing.toSnapshot();
    if (portal !== 'zonaprop' || externalId === undefined || owner.kind !== 'property') {
      return err({ type: 'ListingNotOnZonaprop' });
    }
    return ok(externalId);
  }
}
