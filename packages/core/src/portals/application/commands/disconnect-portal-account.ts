import {
  auditAction,
  err,
  ok,
  type Actor,
  type Clock,
  type ForbiddenError,
  type Result,
} from '../../../shared';
import {
  DisconnectPortalAccountInputSchema,
  type DisconnectPortalAccountInput,
} from '../../contracts';
import type { PortalAccountClosingRequested } from '../../domain/listing.events';
import type { PortalAccount, PortalNotConnectedError } from '../../domain/portal-account';
import { connectionAuditValue, portalAccountTarget } from '../portal-account-audit';
import type { PortalsTransaction, PortalsUnitOfWork } from '../ports/portals-transaction';
import { parseInput, type ValidationFailedError } from '../portals-input';

export type DisconnectPortalAccountError =
  ForbiddenError | ValidationFailedError | PortalNotConnectedError;

/**
 * Cómo terminó: `disconnected` (la cuenta ya quedó desconectada) o `closing_listings` (un job
 * cierra sus avisos en el portal y después la desconecta).
 */
export type DisconnectPortalAccountOutcome = 'disconnected' | 'closing_listings';

/**
 * Desvincula la cuenta del portal y borra sus credenciales. La cuenta queda desactivada.
 *
 * Con `closeListings`, la cuenta no se desconecta todavía: para cerrar los avisos en el portal
 * hacen falta sus credenciales. Se desactiva (no se publica nada nuevo con ella) y un job cierra
 * sus avisos vivos y la desconecta al terminar (`CloseAccountListings`).
 */
export class DisconnectPortalAccount {
  constructor(private readonly deps: { readonly uow: PortalsUnitOfWork; readonly clock: Clock }) {}

  async execute(
    input: DisconnectPortalAccountInput,
    actor: Actor,
  ): Promise<Result<DisconnectPortalAccountOutcome, DisconnectPortalAccountError>> {
    if (!actor.can('portals:manage')) return err({ type: 'Forbidden' });
    const parsed = parseInput(DisconnectPortalAccountInputSchema, input);
    if (parsed.isErr()) return err(parsed.error);
    const { portal, closeListings } = parsed.value;

    return this.deps.uow.run(
      async (tx): Promise<Result<DisconnectPortalAccountOutcome, DisconnectPortalAccountError>> => {
        const account = await tx.accounts.get(portal);
        if (!closeListings) {
          const disconnected = await disconnectAccount(tx, account, actor);
          return disconnected.isErr() ? err(disconnected.error) : ok('disconnected');
        }

        if (!account.isConnected) return err({ type: 'PortalNotConnected' });
        const wasEnabled = account.toSnapshot().isEnabled;
        account.disable();
        await tx.accounts.save(account, actor.id);
        const requested: PortalAccountClosingRequested = {
          type: 'portals.account_closing_requested',
          aggregateId: portal,
          occurredAt: this.deps.clock.now(),
          payload: { portal },
        };
        await tx.events.publish([requested]);
        await tx.audit.record(
          auditAction(actor, portalAccountTarget('portal_account.closing_requested', account), {
            isEnabled: { before: wasEnabled, after: false },
          }),
        );
        return ok('closing_listings');
      },
    );
  }
}

/**
 * Desconecta la cuenta dentro de la transacción: borra sus credenciales y lo audita a nombre de
 * quien la desconecta (el usuario, o el job después de cerrar sus avisos).
 */
export async function disconnectAccount(
  tx: PortalsTransaction,
  account: PortalAccount,
  actor: Actor,
): Promise<Result<void, PortalNotConnectedError>> {
  const before = connectionAuditValue(account);
  const disconnected = account.disconnect();
  if (disconnected.isErr()) return err(disconnected.error);

  await tx.accounts.save(account, actor.id);
  await tx.credentials.delete(account.portal);
  await tx.events.publish(account.pullEvents());
  await tx.audit.record(
    auditAction(actor, portalAccountTarget('portal_account.disconnected', account), {
      account: { before, after: null },
    }),
  );
  return ok(undefined);
}
