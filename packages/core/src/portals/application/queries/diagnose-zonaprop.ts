import { err, ok, type Actor, type ForbiddenError, type Result } from '../../../shared';
import {
  DiagnoseZonapropInputSchema,
  type DiagnoseZonapropInput,
  type ZonapropDiagnosisView,
  type ZonapropSkippedListingView,
} from '../../contracts';
import type { PortalNotConnectedError } from '../../domain/portal-account';
import type { PortalAccountRepository } from '../../domain/portals.repository';
import { listingIdOf, toListingView } from '../listing-support';
import type { PortalCredentialsMissingError } from '../ports/portal-connector';
import type { PortalEnvironmentReader } from '../ports/portal-environment';
import type { PortalsUnitOfWork } from '../ports/portals-transaction';
import type { ZonapropAdRef, ZonapropSupport } from '../ports/zonaprop-support';
import { parseInput, type ValidationFailedError } from '../portals-input';

export type DiagnoseZonapropError =
  ForbiddenError | ValidationFailedError | PortalNotConnectedError | PortalCredentialsMissingError;

interface RequestedAd extends ZonapropAdRef {
  readonly listingId: string | undefined;
}

/**
 * Cómo ve Zonaprop unos avisos y la cuenta, leído en el momento: el aviso tal cual lo guardó, su
 * estado, su calidad, su desempeño y sus mensajes (sin datos personales), y los créditos, la
 * calidad, la reputación y los callbacks de la cuenta. Sirve para probar la integración sin abrir
 * el sitio (el sandbox no tiene páginas públicas). Solo lee y no guarda nada. Lo usa quien
 * administra las cuentas de portales.
 */
export class DiagnoseZonaprop {
  constructor(
    private readonly deps: {
      readonly accounts: PortalAccountRepository;
      readonly uow: PortalsUnitOfWork;
      readonly support: ZonapropSupport;
      readonly environments: PortalEnvironmentReader;
    },
  ) {}

  async execute(
    input: DiagnoseZonapropInput,
    actor: Actor,
  ): Promise<Result<ZonapropDiagnosisView, DiagnoseZonapropError>> {
    if (!actor.can('portals:manage')) return err({ type: 'Forbidden' });
    const parsed = parseInput(DiagnoseZonapropInputSchema, input);
    if (parsed.isErr()) return err(parsed.error);
    const { listingIds, codes, includeAccount } = parsed.value;

    const connection = (await this.deps.accounts.get('zonaprop')).toSnapshot().connection;
    if (!connection) return err({ type: 'PortalNotConnected' });
    const agencyCode = connection.externalAccountId;

    const { requested, skipped, locals } = await this.#resolve([...new Set(listingIds)]);
    for (const { code, kind } of codes) {
      if (!requested.some((r) => r.code === code && r.kind === kind)) {
        requested.push({ listingId: undefined, code, kind });
      }
    }

    const [ads, account] = await Promise.all([
      requested.length === 0
        ? Promise.resolve(ok([]))
        : this.deps.support.probeAds({
            agencyCode,
            ads: requested.map(({ code, kind }) => ({ code, kind })),
          }),
      includeAccount
        ? this.deps.support.probeAccount({ agencyCode })
        : Promise.resolve(ok(undefined)),
    ]);
    if (ads.isErr()) return err(ads.error);
    if (account.isErr()) return err(account.error);

    return ok({
      environment: this.deps.environments.environmentOf('zonaprop'),
      agencyCode,
      listings: requested.map((ad) => ({
        listingId: ad.listingId,
        code: ad.code,
        kind: ad.kind,
        local: ad.listingId === undefined ? undefined : locals.get(ad.listingId),
        probes: ads.value.find((p) => p.code === ad.code && p.kind === ad.kind)?.probes ?? {},
      })),
      skipped,
      account: account.value,
    });
  }

  /** Las publicaciones pedidas que tienen aviso en Zonaprop, y las que no, con el motivo. */
  async #resolve(listingIds: readonly string[]) {
    const requested: RequestedAd[] = [];
    const skipped: ZonapropSkippedListingView[] = [];
    const locals = new Map<string, ReturnType<typeof toListingView>>();
    if (listingIds.length === 0) return { requested, skipped, locals };

    const found = await this.deps.uow.run((tx) =>
      Promise.all(
        listingIds.map(async (listingId) => {
          const id = listingIdOf(listingId);
          return {
            listingId,
            listing: id === undefined ? undefined : await tx.listings.findById(id),
          };
        }),
      ),
    );
    for (const { listingId, listing } of found) {
      if (!listing) {
        skipped.push({ listingId, reason: 'NotFound' });
        continue;
      }
      const { portal, externalId, owner } = listing.toSnapshot();
      if (portal !== 'zonaprop') {
        skipped.push({ listingId, reason: 'OtherPortal' });
        continue;
      }
      locals.set(listingId, toListingView(listing));
      if (externalId === undefined) {
        skipped.push({ listingId, reason: 'NeverSent' });
        continue;
      }
      requested.push({ listingId, code: externalId, kind: owner.kind });
    }
    return { requested, skipped, locals };
  }
}
