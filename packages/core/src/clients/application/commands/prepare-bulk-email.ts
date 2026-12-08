import { accessScope, canActOn, OWNERSHIP_RULES } from '../../../identity';
import type { CompanySettingsReader } from '../../../settings';
import {
  auditAction,
  err,
  nextId,
  ok,
  toAuditValue,
  type Actor,
  type Clock,
  type ForbiddenError,
  type IdGenerator,
  type Result,
} from '../../../shared';
import {
  PrepareBulkEmailInputSchema,
  type PrepareBulkEmailInput,
  type PrepareBulkEmailOutput,
} from '../../contracts';
import { bulkEmailDraft } from '../../domain/bulk-email-draft';
import { listingSentActivity } from '../../domain/client-activity';
import { latestOpenOpportunity } from '../../domain/opportunity';
import { fillVariables, type QuickReplyValues } from '../../domain/quick-reply';
import {
  publicPropertyUrl,
  SharedListing,
  type NoListingsToSendError,
  type TooManyListingsError,
} from '../../domain/shared-listing';
import { clientTarget, findClient, invalidInput, type InvalidInputError } from '../client-support';
import { featureListingsForClient } from '../featured-support';
import type { ClientListings } from '../ports/client-record-query';
import type { ClientsUnitOfWork } from '../ports/clients-transaction';
import type { AgentNames, PropertyProfiles } from '../ports/property-interest-query';
import type { PublicListings, SharedListingTokens } from '../ports/shared-listing-ports';
import type { ListingNotFoundError } from './feature-properties';
import type {
  ListingNotPublicError,
  NoRecipientError,
  SendingNotConfiguredError,
} from './send-listings';

export type PrepareBulkEmailError =
  | ForbiddenError
  | InvalidInputError
  | ListingNotFoundError
  | ListingNotPublicError
  | NoListingsToSendError
  | TooManyListingsError
  | NoRecipientError
  | SendingNotConfiguredError;

/**
 * Pantalla Búsquedas: mandarles propiedades por email a varios contactos desde el correo de la
 * computadora del asesor. Arma un solo correo (los contactos van en copia oculta) con el link a la
 * ficha pública de cada propiedad, y registra un envío por contacto como cualquier otro: actividad,
 * oportunidad abierta, destacadas e historial. El correo lo manda el asesor: acá no sale nada.
 *
 * Se saltean los contactos que el actor no puede editar, los de la papelera, los propietarios cuyos
 * datos no puede ver y los que no tienen email. Las variables del contacto quedan vacías: el mismo
 * texto va a todos.
 */
export class PrepareBulkEmail {
  constructor(
    private readonly deps: {
      readonly uow: ClientsUnitOfWork;
      readonly listings: ClientListings;
      readonly profiles: PropertyProfiles;
      readonly publicListings: PublicListings;
      readonly tokens: SharedListingTokens;
      readonly settings: CompanySettingsReader;
      readonly agents: AgentNames;
      /** URL del sitio público. Sin ella, no hay links que mandar. */
      readonly siteUrl: string | undefined;
      readonly ids: IdGenerator;
      readonly clock: Clock;
    },
  ) {}

  async execute(
    input: PrepareBulkEmailInput,
    actor: Actor,
  ): Promise<Result<PrepareBulkEmailOutput, PrepareBulkEmailError>> {
    const rule = OWNERSHIP_RULES.clientsUpdate;
    if (accessScope(actor, rule) === undefined) return err({ type: 'Forbidden' });

    const parsed = PrepareBulkEmailInputSchema.safeParse(input);
    if (!parsed.success) return err(invalidInput(parsed.error));
    const { siteUrl } = this.deps;
    if (siteUrl === undefined) return err({ type: 'SendingNotConfigured' });
    const requested = [...new Set(parsed.data.propertyIds.map((id) => id.toLowerCase()))];
    const clientIds = [...new Set(parsed.data.clientIds.map((id) => id.toLowerCase()))];

    // Las propiedades son de otro módulo: se leen por su API pública, fuera de la transacción.
    const listings = await this.deps.listings.summaries(requested, actor);
    if (requested.some((id) => !listings.has(id))) return err({ type: 'ListingNotFound' });
    const slugs = await this.deps.publicListings.slugs(requested);
    const unlisted = requested.filter((id) => !slugs.has(id));
    if (unlisted.length > 0) {
      return err({
        type: 'ListingNotPublic',
        codes: unlisted.map((id) => listings.get(id)?.code ?? id),
      });
    }
    const links = requested.flatMap((id) => {
      const listing = listings.get(id);
      const slug = slugs.get(id);
      return listing === undefined || slug === undefined
        ? []
        : [{ title: listing.title, url: publicPropertyUrl(siteUrl, slug) }];
    });
    const profiles = await this.deps.profiles.findMany(requested, actor);
    const company = (await this.deps.settings.get()).toSnapshot();
    const advisorName = (await this.deps.agents.names([actor.id])).get(actor.id);
    const now = this.deps.clock.now();

    return this.deps.uow.run(
      async (tx): Promise<Result<PrepareBulkEmailOutput, PrepareBulkEmailError>> => {
        const bcc: string[] = [];
        for (const clientId of clientIds) {
          const client = await findClient(tx.clients, clientId);
          if (
            client === undefined ||
            client.isDeleted ||
            !canActOn(actor, rule, client.ownership) ||
            (client.isOwner && !actor.can('clients:read-owners'))
          ) {
            continue;
          }
          const email = client.email?.value;
          if (email === undefined) continue;

          const opportunity = latestOpenOpportunity(
            await tx.opportunities.findOpenByClient(client.id),
          );
          // El correo lleva los links a la web, no el del envío: el token no se comparte.
          const sent = SharedListing.send({
            id: nextId<'SharedListing'>(this.deps.ids),
            tokenHash: this.deps.tokens.issue().hash,
            clientId: client.id,
            opportunityId: opportunity?.id,
            channel: 'email',
            propertyIds: requested,
            by: actor.id,
            now,
          });
          if (sent.isErr()) return err(sent.error);
          const listing = sent.value;
          await tx.sharedListings.save(listing, actor.id);
          await tx.activities.add(
            listingSentActivity({
              id: this.deps.ids.next(),
              clientId: client.id,
              opportunityId: opportunity?.id,
              channel: 'email',
              propertyIds: listing.propertyIds,
              actorId: actor.id,
              now,
            }),
            actor.id,
          );
          await tx.events.publish(listing.pullEvents());
          await featureListingsForClient(tx, {
            client,
            propertyIds: requested,
            profiles,
            opportunity,
            actor,
            ids: this.deps.ids,
            now,
          });
          // El destinatario es un dato personal: queda que se envió, por dónde y qué.
          await tx.audit.record(
            auditAction(actor, clientTarget('client.listings_sent', client.id), {
              sharedListingId: { before: null, after: listing.id },
              channel: { before: null, after: 'email' },
              propertyIds: { before: null, after: toAuditValue(listing.propertyIds) },
              ...(opportunity ? { opportunityId: { before: null, after: opportunity.id } } : {}),
            }),
          );
          bcc.push(email);
        }
        if (bcc.length === 0) return err({ type: 'NoRecipient', channel: 'email' });

        const values: QuickReplyValues = {
          nombre_contacto: undefined,
          primer_nombre_contacto: undefined,
          nombre_asesor: advisorName,
          nombre_empresa: company.name,
        };
        const draft = bulkEmailDraft({
          message:
            parsed.data.message === undefined
              ? undefined
              : fillVariables(parsed.data.message, values),
          subject:
            parsed.data.subject === undefined
              ? undefined
              : fillVariables(parsed.data.subject, values),
          companyName: company.name,
          advisorName,
          links,
        });
        return ok({ bcc, ...draft, skippedCount: clientIds.length - bcc.length });
      },
    );
  }
}
