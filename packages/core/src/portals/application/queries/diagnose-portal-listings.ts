import { err, ok, type Actor, type ForbiddenError, type Result } from '../../../shared';
import {
  DiagnosePortalListingsInputSchema,
  type DiagnosePortalListingsInput,
  type PortalListingsDiagnosisView,
} from '../../contracts';
import type { PortalNotConnectedError } from '../../domain/portal-account';
import type { PortalAccountRepository } from '../../domain/portals.repository';
import type { PortalUnavailableError } from '../ports/portal-authorizer';
import type { PortalCredentialsMissingError } from '../ports/portal-connector';
import type { PortalListingDiagnosticsReader } from '../ports/portal-listing-diagnostics';
import { parseInput, type ValidationFailedError } from '../portals-input';

export type DiagnosePortalListingsError =
  | ForbiddenError
  | ValidationFailedError
  | PortalNotConnectedError
  | PortalUnavailableError
  | PortalCredentialsMissingError;

/**
 * Cómo ve MercadoLibre unos avisos de la cuenta conectada y sus paquetes, leído en el momento: para
 * diagnosticar por qué el portal cierra o pausa un aviso. Solo lee y no guarda nada. Lo usa quien
 * administra las cuentas de portales.
 */
export class DiagnosePortalListings {
  constructor(
    private readonly deps: {
      readonly accounts: PortalAccountRepository;
      readonly reader: PortalListingDiagnosticsReader;
    },
  ) {}

  async execute(
    input: DiagnosePortalListingsInput,
    actor: Actor,
  ): Promise<Result<PortalListingsDiagnosisView, DiagnosePortalListingsError>> {
    if (!actor.can('portals:manage')) {
      return err({ type: 'Forbidden' });
    }
    const parsed = parseInput(DiagnosePortalListingsInputSchema, input);
    if (parsed.isErr()) return err(parsed.error);
    const { portal, externalIds, includeSecondaryPictures, includeReferenceMatches } = parsed.value;

    const connection = (await this.deps.accounts.get(portal)).toSnapshot().connection;
    if (!connection) return err({ type: 'PortalNotConnected' });

    const diagnosis = await this.deps.reader.diagnose({
      portal,
      externalAccountId: connection.externalAccountId,
      externalIds: [...new Set(externalIds)],
      ...(includeSecondaryPictures ? { includeSecondaryPictures } : {}),
      ...(includeReferenceMatches ? { includeReferenceMatches } : {}),
    });
    if (diagnosis.isErr()) return err(diagnosis.error);
    return ok({
      items: diagnosis.value.items,
      packages: diagnosis.value.packages,
      account: diagnosis.value.account,
      accountProbes: diagnosis.value.accountProbes,
    });
  }
}
