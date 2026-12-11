import { err, ok, type Actor, type ForbiddenError, type Result } from '../../../shared';
import {
  ValidateMercadoLibreListingInputSchema,
  type ValidateMercadoLibreListingInput,
} from '../../contracts';
import type {
  PortalAccountChangedError,
  PortalNotConnectedError,
} from '../../domain/portal-account';
import { listingIdOf, type ListingNotFoundError } from '../listing-support';
import type { ListingSourceReader } from '../ports/listing-source';
import type {
  MercadoLibrePropertyValidation,
  MercadoLibrePropertyValidator,
  PortalSyncError,
} from '../ports/portal-connector';
import type { PortalsUnitOfWork } from '../ports/portals-transaction';
import { parseInput, type ValidationFailedError } from '../portals-input';

type ValidationError =
  | ForbiddenError
  | ValidationFailedError
  | ListingNotFoundError
  | PortalNotConnectedError
  | PortalAccountChangedError
  | PortalSyncError;

type ValidationView = MercadoLibrePropertyValidation & {
  readonly listingId: string;
  readonly propertyCode: string;
  readonly sellerId: string;
};

/** Valida el cuerpo de alta actual de una publicación local, incluso si ya fue dada de baja. */
export class ValidateMercadoLibreListing {
  constructor(
    private readonly deps: {
      readonly uow: PortalsUnitOfWork;
      readonly reader: ListingSourceReader;
      readonly validator: MercadoLibrePropertyValidator;
    },
  ) {}

  async execute(
    input: ValidateMercadoLibreListingInput,
    actor: Actor,
  ): Promise<Result<ValidationView, ValidationError>> {
    if (!actor.can('portals:manage')) return err({ type: 'Forbidden' });
    const parsed = parseInput(ValidateMercadoLibreListingInputSchema, input);
    if (parsed.isErr()) return err(parsed.error);
    const { expectedSellerId, compareWithoutAttribute } = parsed.value;
    const id = listingIdOf(parsed.value.listingId);
    if (id === undefined) return err({ type: 'ListingNotFound' });

    const { listing, connection } = await this.deps.uow.run(async (tx) => ({
      listing: (await tx.listings.findById(id))?.toSnapshot(),
      connection: (await tx.accounts.get('mercadolibre')).toSnapshot().connection,
    }));
    if (listing?.portal !== 'mercadolibre' || listing.owner.kind !== 'property') {
      return err({ type: 'ListingNotFound' });
    }
    if (connection === undefined) return err({ type: 'PortalNotConnected' });
    if (connection.externalAccountId !== expectedSellerId)
      return err({ type: 'PortalAccountChanged' });

    const source = await this.deps.reader.read(listing.owner.id);
    if (source === undefined) return err({ type: 'ListingNotFound' });
    const result = await this.deps.validator.validatePropertyCreate(
      {
        kind: 'property',
        listingId: id,
        source,
        operation: listing.operation,
        listingType: listing.listingType,
        plan: listing.plan,
      },
      expectedSellerId,
      compareWithoutAttribute,
    );
    if (result.isErr()) return err(result.error);
    return ok({
      ...result.value,
      listingId: id,
      propertyCode: source.code,
      sellerId: expectedSellerId,
    });
  }
}
