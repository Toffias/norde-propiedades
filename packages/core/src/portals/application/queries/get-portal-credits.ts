import { err, ok, type Actor, type ForbiddenError, type Result } from '../../../shared';
import { canSeePortals } from '../portals-access';
import { PortalInputSchema, type PortalCreditView, type PortalInput } from '../../contracts';
import { PORTAL_CATALOG } from '../../domain/portal';
import type { PortalNotConnectedError } from '../../domain/portal-account';
import type { PortalAccountRepository } from '../../domain/portals.repository';
import type { PortalAccountDirectory, PortalCreditsError } from '../ports/portal-account-directory';
import { parseInput, type ValidationFailedError } from '../portals-input';

export type GetPortalCreditsError =
  ForbiddenError | ValidationFailedError | PortalNotConnectedError | PortalCreditsError;

/**
 * Los créditos de publicación que le quedan a una cuenta, por plan, en los portales donde el aviso
 * elige plan (Zonaprop; en MercadoLibre, el cupo de cada tipo de aviso según sus paquetes).
 * Se leen del portal en el momento: no se guardan. Los ve quien conecta o quien publica.
 */
export class GetPortalCredits {
  constructor(
    private readonly deps: {
      readonly accounts: PortalAccountRepository;
      readonly directory: PortalAccountDirectory;
    },
  ) {}

  async execute(
    input: PortalInput,
    actor: Actor,
  ): Promise<Result<readonly PortalCreditView[], GetPortalCreditsError>> {
    if (!canSeePortals(actor)) {
      return err({ type: 'Forbidden' });
    }
    const parsed = parseInput(PortalInputSchema, input);
    if (parsed.isErr()) return err(parsed.error);
    const { portal } = parsed.value;
    if (!PORTAL_CATALOG[portal].choosesPlan) {
      return err({ type: 'ValidationFailed', issues: ['Este portal no usa planes.'] });
    }

    const connection = (await this.deps.accounts.get(portal)).toSnapshot().connection;
    if (!connection) return err({ type: 'PortalNotConnected' });

    const credits = await this.deps.directory.credits({
      portal,
      externalAccountId: connection.externalAccountId,
    });
    if (credits.isErr()) return err(credits.error);
    return ok(
      credits.value.map(({ plan, available, unlimited, contracted, publishes }) => ({
        plan,
        available,
        unlimited,
        contracted,
        publishes,
      })),
    );
  }
}
