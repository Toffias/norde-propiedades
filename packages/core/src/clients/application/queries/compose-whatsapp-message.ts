import { accessScope, canActOn, OWNERSHIP_RULES } from '../../../identity';
import type { CompanySettingsReader } from '../../../settings';
import { err, ok, Phone, type Actor, type ForbiddenError, type Result } from '../../../shared';
import {
  ComposeWhatsappMessageInputSchema,
  type ComposeWhatsappMessageInput,
  type ComposeWhatsappMessageOutput,
} from '../../contracts';
import type { Client, ClientInTrashError } from '../../domain/client';
import { fillVariables, firstNameOf } from '../../domain/quick-reply';
import {
  publicPropertyUrl,
  whatsappAppUrl,
  whatsappMessageWithLinks,
} from '../../domain/shared-listing';
import {
  findClient,
  invalidInput,
  type ClientNotFoundError,
  type InvalidInputError,
} from '../client-support';
import type {
  ListingNotPublicError,
  NoRecipientError,
  SendingNotConfiguredError,
} from '../commands/send-listings';
import type { ListingNotFoundError } from '../commands/feature-properties';
import type { ClientListings } from '../ports/client-record-query';
import type { ClientsUnitOfWork } from '../ports/clients-transaction';
import type { AgentNames } from '../ports/property-interest-query';
import type { PublicListings } from '../ports/shared-listing-ports';

/** Sin texto ni propiedades no hay nada que mandar. */
export interface EmptyWhatsappMessageError {
  readonly type: 'EmptyWhatsappMessage';
}

export type ComposeWhatsappMessageError =
  | ForbiddenError
  | InvalidInputError
  | ClientNotFoundError
  | ClientInTrashError
  | ListingNotFoundError
  | ListingNotPublicError
  | NoRecipientError
  | SendingNotConfiguredError
  | EmptyWhatsappMessageError;

/**
 * Arma el mensaje de WhatsApp para un contacto (el ícono de WhatsApp en Oportunidades): completa
 * las variables de las respuestas rápidas, agrega el link a la ficha pública de cada propiedad y
 * devuelve el link que abre WhatsApp de escritorio o WhatsApp Web con el mensaje escrito. El
 * asesor lo envía desde su WhatsApp: acá no se guarda nada.
 */
export class ComposeWhatsappMessage {
  constructor(
    private readonly deps: {
      readonly uow: ClientsUnitOfWork;
      readonly listings: ClientListings;
      readonly publicListings: PublicListings;
      readonly settings: CompanySettingsReader;
      readonly agents: AgentNames;
      /** URL del sitio público. Sin ella, se puede escribir pero no agregar propiedades. */
      readonly siteUrl: string | undefined;
    },
  ) {}

  async execute(
    input: ComposeWhatsappMessageInput,
    actor: Actor,
  ): Promise<Result<ComposeWhatsappMessageOutput, ComposeWhatsappMessageError>> {
    const rule = OWNERSHIP_RULES.clientsRead;
    if (accessScope(actor, rule) === undefined) return err({ type: 'Forbidden' });

    const parsed = ComposeWhatsappMessageInputSchema.safeParse(input);
    if (!parsed.success) return err(invalidInput(parsed.error));
    const { message, app } = parsed.data;
    const requested = [...new Set(parsed.data.propertyIds.map((id) => id.toLowerCase()))];
    if (message === '' && requested.length === 0) return err({ type: 'EmptyWhatsappMessage' });

    const client = await this.deps.uow.run((tx) => findClient(tx.clients, parsed.data.clientId));
    if (!client) return err({ type: 'ClientNotFound' });
    if (!canActOn(actor, rule, client.ownership)) return err({ type: 'Forbidden' });
    if (client.isDeleted) return err({ type: 'ClientInTrash' });
    // Sin permiso para ver los datos de un propietario, tampoco se le escribe desde acá.
    if (client.isOwner && !actor.can('clients:read-owners')) return err({ type: 'Forbidden' });
    const phone = phoneOf(client, parsed.data.phone);
    if (phone === undefined) return err({ type: 'NoRecipient', channel: 'whatsapp' });

    const links: { readonly title: string; readonly url: string }[] = [];
    if (requested.length > 0) {
      const { siteUrl } = this.deps;
      if (siteUrl === undefined) return err({ type: 'SendingNotConfigured' });
      // Las propiedades son de otro módulo: se leen por su API pública.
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
      for (const id of requested) {
        const listing = listings.get(id);
        const slug = slugs.get(id);
        if (listing === undefined || slug === undefined) continue;
        links.push({ title: listing.title, url: publicPropertyUrl(siteUrl, slug) });
      }
    }

    const company = (await this.deps.settings.get()).toSnapshot();
    const advisorName = (await this.deps.agents.names([actor.id])).get(actor.id);
    const text = fillVariables(message, {
      nombre_contacto: client.name,
      primer_nombre_contacto: firstNameOf(client.name),
      nombre_asesor: advisorName,
      nombre_empresa: company.name,
    });
    return ok({ url: whatsappAppUrl(app, phone, whatsappMessageWithLinks(text, links)) });
  }
}

/** El teléfono elegido, si es del contacto; sin elegir, el principal. */
function phoneOf(client: Client, chosen: string | undefined): Phone | undefined {
  if (chosen === undefined) return client.phone;
  const wanted = Phone.create(chosen);
  if (wanted.isErr()) return undefined;
  return client.phones.find((p) => p.phone.sameContactAs(wanted.value))?.phone;
}
