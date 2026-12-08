import {
  auditAction,
  diffChanges,
  Email,
  err,
  ok,
  Phone,
  type Actor,
  type Clock,
  type ForbiddenError,
  type IdGenerator,
  type InvalidEmailError,
  type InvalidPhoneError,
  type Result,
} from '../../../shared';
import {
  RegisterContactInputSchema,
  type RegisterContactInput,
  type RegisterContactOutput,
} from '../../contracts';
import type { MissingContactInfoError } from '../../domain/client';
import { maskSensitiveNumbers } from '../../domain/contact-masking';
import { unverifiedContactNeedsReview } from '../../domain/contact-verification';
import { findExistingClient } from '../../domain/duplicate-check';
import type { Inquiry } from '../../domain/inquiry';
import type { Opportunity } from '../../domain/opportunity';
import { recordIncomingContact } from '../incoming-contact';
import { assignmentState } from '../inquiry-assignment';
import { receiveInquiryIn } from '../inquiry-intake';
import { inquiryTarget } from '../inquiry-support';
import type { ClientsTransaction, ClientsUnitOfWork } from '../ports/clients-transaction';
import { recordContactSearch } from '../contact-search';
import type { InquiryPropertyLookup } from '../ports/inquiry-property-lookup';
import type { SavedSearchLocations } from '../ports/saved-search-locations';

export type RegisterContactError =
  | ForbiddenError
  | { readonly type: 'InvalidInput'; readonly issues: readonly string[] }
  | InvalidPhoneError
  | InvalidEmailError
  | MissingContactInfoError;

/**
 * Registra un contacto que trae el agente de IA: deduplica el cliente por teléfono o email (con la
 * misma regla que el alta manual), agrega el canal y abre una oportunidad, o suma el pedido a la
 * oportunidad abierta por lo mismo. Si el cliente estaba en la papelera, lo restaura: volvió a
 * contactarse.
 *
 * Además deja la consulta en la bandeja (#45), una por oportunidad: pendiente si la oportunidad no
 * tiene agente (asignarla le pone uno), o ya asignada a su agente si lo tiene. Si el cliente contó
 * qué busca, esa búsqueda queda en el contacto, atada a la oportunidad (`recordContactSearch`).
 *
 * En el chat del sitio el teléfono y el email los escribe el visitante (#221): si apuntan a un
 * cliente que no llegó por esa charla, o la charla ya registró a otro, no se toca ningún cliente y
 * solo queda la consulta pendiente, para que una persona la revise y la asigne.
 */
export class RegisterContact {
  constructor(
    private readonly deps: {
      readonly uow: ClientsUnitOfWork;
      readonly properties: InquiryPropertyLookup;
      /** Para verificar las ubicaciones de la búsqueda que trae el agente. */
      readonly locations: SavedSearchLocations;
      readonly ids: IdGenerator;
      readonly clock: Clock;
    },
  ) {}

  async execute(
    input: RegisterContactInput,
    actor: Actor,
  ): Promise<Result<RegisterContactOutput, RegisterContactError>> {
    if (!actor.can('clients:create') || !actor.can('inquiries:receive')) {
      return err({ type: 'Forbidden' });
    }

    const parsed = RegisterContactInputSchema.safeParse(input);
    if (!parsed.success) {
      return err({ type: 'InvalidInput', issues: parsed.error.issues.map((i) => i.message) });
    }
    const data = parsed.data;

    let phone: Phone | undefined;
    if (data.phone !== undefined) {
      const created = Phone.create(data.phone);
      if (created.isErr()) return err(created.error);
      phone = created.value;
    }
    let email: Email | undefined;
    if (data.email !== undefined) {
      const created = Email.create(data.email);
      if (created.isErr()) return err(created.error);
      email = created.value;
    }

    const contact = { name: data.name, phone, email };
    const { propertyId } = data.opportunity;
    const property =
      propertyId === undefined ? undefined : await this.deps.properties.facts(propertyId);
    const now = this.deps.clock.now();
    // Solo las que existen en el catálogo: un ID inventado no entra en la búsqueda del contacto.
    const requestedLocations = data.opportunity.searchLocationIds ?? [];
    const locationIds =
      requestedLocations.length === 0
        ? []
        : [...(await this.deps.locations.labels(requestedLocations, actor)).keys()];

    return this.deps.uow.run(
      async (tx): Promise<Result<RegisterContactOutput, RegisterContactError>> => {
        const keys = {
          phones: contact.phone ? [contact.phone] : [],
          emails: contact.email ? [contact.email] : [],
        };
        const existing = findExistingClient(await tx.clients.findMatching(keys), keys);
        const message =
          data.opportunity.note === undefined
            ? undefined
            : maskSensitiveNumbers(data.opportunity.note);
        const needsReview = unverifiedContactNeedsReview({
          channel: data.channel,
          channelExternalId: data.channelExternalId,
          existing,
          clientsInConversation: await tx.clients.countReachedThrough(
            data.channel,
            data.channelExternalId,
          ),
        });
        if (needsReview) {
          const review = await receiveInquiryIn(
            tx,
            actor,
            { ids: this.deps.ids, now },
            {
              channel: data.channel,
              // Cada pedido es una consulta aparte: ninguna tiene oportunidad todavía.
              externalId: `${data.channelExternalId}:${this.deps.ids.next()}`,
              receivedAt: now,
              name: contact.name,
              phone,
              email,
              message,
              propertyId,
              developmentId: undefined,
              property,
            },
          );
          if (review.isErr()) return err(review.error);
          return ok({ status: 'pending_review', inquiryId: review.value.inquiry.id });
        }

        const recorded = await recordIncomingContact(
          tx,
          actor,
          { ids: this.deps.ids, now },
          {
            existing,
            contact,
            channel: data.channel,
            channelExternalId: data.channelExternalId,
            opportunity: data.opportunity,
          },
        );
        if (recorded.isErr()) return err(recorded.error);
        const { client, opportunity, clientCreated, opportunityCreated } = recorded.value;
        await recordContactSearch(
          tx,
          actor,
          { ids: this.deps.ids, now },
          {
            client,
            opportunity,
            type: data.opportunity.type,
            search: data.opportunity.search,
            locationIds,
          },
        );

        const inbox = await receiveInquiryIn(
          tx,
          actor,
          { ids: this.deps.ids, now },
          {
            channel: data.channel,
            // Una por oportunidad: otro pedido por lo mismo no suma otra consulta a la bandeja.
            externalId: opportunity.id,
            receivedAt: now,
            name: contact.name,
            phone,
            email,
            message,
            propertyId,
            developmentId: undefined,
            property,
            opportunityId: opportunity.id,
          },
        );
        // `recordIncomingContact` ya exigió un teléfono o un email.
        if (inbox.isErr()) throw new Error('Inquiry without contact info after registering it');
        if (!inbox.value.duplicate) {
          await this.assignToOwner(tx, actor, inbox.value.inquiry, opportunity, client.id, now);
        }

        return ok({
          status: 'registered',
          clientId: client.id,
          opportunityId: opportunity.id,
          clientCreated,
          opportunityCreated,
        });
      },
    );
  }

  /**
   * Si la oportunidad ya tiene agente, la consulta queda asignada a él: no hay nada que repartir.
   * Si no, queda pendiente en la bandeja.
   */
  private async assignToOwner(
    tx: ClientsTransaction,
    actor: Actor,
    inquiry: Inquiry,
    opportunity: Opportunity,
    clientId: string,
    now: Date,
  ): Promise<void> {
    const { ownerId, ownerBranchId } = opportunity.ownership;
    if (ownerId === undefined) return;
    const before = assignmentState(inquiry);
    const assigned = inquiry.assign({
      clientId,
      opportunityId: opportunity.id,
      agent: { agentId: ownerId, branchId: ownerBranchId },
      by: actor.id,
      now,
    });
    // Recién recibida: está pendiente.
    if (assigned.isErr()) throw new Error(`Inquiry ${inquiry.id} is not pending`);
    await tx.inquiries.save(inquiry, actor.id);
    await tx.events.publish(inquiry.pullEvents());
    await tx.audit.record(
      auditAction(
        actor,
        inquiryTarget('inquiry.assigned', inquiry),
        diffChanges(before, assignmentState(inquiry)),
      ),
    );
  }
}
