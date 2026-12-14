import type {
  DeleteAppraisalPhotoFiles,
  EraseClientAppraisals,
  MoveMergedClientAppraisals,
} from '@norde/core/appraisals';
import type {
  ApplyOpportunityRules,
  MoveAgentBranchRecords,
  MatchFollowUps,
  ReassignAgentPortfolio,
  NotifyTeamOfOpportunity,
  OpportunityRuleEvent,
  RecordClientActivity,
  RouteInquiry,
  RunClientImport,
  RunOpportunityBulkOperation,
  FlagOverdueOpportunities,
  PurgeExpiredSearchSubscriptions,
  SendFollowUpDigests,
} from '@norde/core/clients';
import type {
  EraseClientConversations,
  MoveMergedClientConversations,
} from '@norde/core/conversations';
import type {
  MoveMergedClientFavorites,
  RecordPortfolioReassignmentPart,
  RemoveErasedClientFavorites,
  RunTokkoUsersImport,
} from '@norde/core/identity';
import type {
  MoveMergedClientNotifications,
  NotifyAssignment,
  NotifyAssignmentInput,
  RemoveErasedClientNotifications,
} from '@norde/core/notifications';
import {
  PORTALS,
  PORTAL_CATALOG,
  type CloseAccountListings,
  type ObserveCreatedListing,
  type PullPortalLeads,
  type ReconcileListing,
  type ReconcileListings,
  type RequestAllListingsSync,
  type RequestListingSync,
  type SyncListing,
} from '@norde/core/portals';
import {
  CreatePropertyFromAppraisalInputSchema,
  type CreatePropertyFromAppraisal,
  type DeleteStoredMediaFiles,
  type MoveMergedClientLinks,
  type MoveProducerBranchRecords,
  type ReassignProducerPortfolio,
  type UnlinkErasedClients,
  type GenerateMediaVariants,
  type GenerateReservedCover,
  type RequestReservedCovers,
  type RenderPropertyDocument,
  type RenderPropertyListDocument,
  type RevalidatePublicDevelopment,
  type RevalidatePublicProperty,
  type RunDevelopmentUnitImport,
  type RunPropertyImport,
  type RunTokkoApiPropertyImport,
} from '@norde/core/properties';
import { PortfolioReassignmentInputSchema, type Actor, type Result } from '@norde/core/shared';
import type { Logger } from 'pino';
import { z } from 'zod';

/** Evento de dominio tal como lo entrega la cola. */
export interface DeliveredEvent {
  readonly id: string;
  readonly type: string;
  readonly occurredAt: Date;
  readonly payload: unknown;
}

/**
 * Reacción a un evento. Cada una llama **un** caso de uso. Si lanza, la cola reintenta con
 * backoff; un error esperado (`Err`) se registra y no se reintenta.
 */
export interface EventSubscription {
  readonly eventType: string;
  readonly name: string;
  handle(event: DeliveredEvent): Promise<void>;
  /** Cuánto puede tardar antes de que la cola lo dé por vencido (15 minutos si no se dice). */
  readonly expireInSeconds?: number;
  /** Como mucho un job cada tantos segundos por aggregate: los del medio se juntan en uno. */
  readonly throttleSeconds?: number;
  /** Diferir la entrega desde la hora del evento, aunque el outbox tarde en despacharlo. */
  readonly delaySeconds?: number;
  /** Cero para observaciones que vencen y no deben reintentarse. */
  readonly retryLimit?: number;
}

const OpportunityPayloadSchema = z.object({ opportunityId: z.string(), clientId: z.string() });
const ConversationLinkedPayloadSchema = z.object({
  conversationId: z.string(),
  clientId: z.string(),
  // Los eventos anteriores a que el payload trajera el canal no lo tienen.
  channel: z.string().default('unknown'),
});
const MediaPayloadSchema = z.object({ mediaId: z.uuid() });
const StatusChangedPayloadSchema = z.object({ propertyId: z.uuid(), to: z.string() });
const MediaDeletedPayloadSchema = z.object({ storageKeys: z.array(z.string()).max(10) });
const PropertyPayloadSchema = z.object({ propertyId: z.uuid() });
const MediaOwnerPayloadSchema = z.object({
  ownerKind: z.enum(['property', 'development']),
  ownerId: z.uuid(),
});
const DocumentPayloadSchema = z.object({ documentId: z.uuid() });
const ImportPayloadSchema = z.object({ importId: z.uuid() });
/** `requestId` es la corrida guardada (los de antes de guardarla no tienen una). */
const TokkoUsersPayloadSchema = z.object({ requestId: z.uuid().optional() });
/** Unas 4.000 fotos a unos segundos cada una, con margen. Si se corta, retoma donde quedó. */
const TOKKO_API_IMPORT_EXPIRE_SECONDS = 6 * 60 * 60;
/** Unas 28.000 fichas de contactos de a 50, con margen. */
const TOKKO_USERS_IMPORT_EXPIRE_SECONDS = 60 * 60;
const ErasedPayloadSchema = z.object({ erasedClientIds: z.array(z.uuid()).min(1) });
const MergedPayloadSchema = z.object({ clientId: z.uuid(), mergedClientId: z.uuid() });
const UserBranchChangedPayloadSchema = z.object({
  userId: z.uuid(),
  fromBranchId: z.uuid(),
  toBranchId: z.uuid(),
});
/** Lo que avisa cada módulo al terminar su parte de una reasignación de cartera (#248). */
const PortfolioPartFailureSchema = z.enum(['target_unavailable', 'requester_unavailable']);
const AgentPortfolioReassignedPayloadSchema = z.object({
  reassignmentId: z.uuid(),
  clients: z.int().min(0),
  opportunities: z.int().min(0),
  skipped: z.int().min(0),
  failure: PortfolioPartFailureSchema.nullish(),
});
const ProducerPortfolioReassignedPayloadSchema = z.object({
  reassignmentId: z.uuid(),
  properties: z.int().min(0),
  developments: z.int().min(0),
  skipped: z.int().min(0),
  failure: PortfolioPartFailureSchema.nullish(),
});
const RulePayloadSchema = z.object({
  opportunityId: z.string(),
  // Solo en las reasignaciones; sin agente, la dejó sin nadie a cargo.
  toAgentId: z.string().nullish(),
});
/** Un envío de propiedades o una reacción (#104): sin oportunidad abierta, no hay regla. */
const SendPayloadSchema = z.object({
  opportunityId: z.string().nullish(),
  reaction: z.enum(['liked', 'disliked']).optional(),
});
const BulkPayloadSchema = z.object({ operationId: z.uuid() });
/** Precio en centavos como texto (el payload es JSON). Los eventos anteriores a #106 no lo traen. */
const CentsSchema = z
  .string()
  .regex(/^\d{1,18}$/)
  .transform((cents) => BigInt(cents));
const PriceChangedPayloadSchema = z.object({
  propertyId: z.uuid(),
  operation: z.string().min(1).max(40),
  oldPriceCents: CentsSchema.optional(),
  newPriceCents: CentsSchema.optional(),
});
const InquiryPayloadSchema = z.object({ inquiryId: z.uuid() });
const AppraisalPhotoDeletedPayloadSchema = z.object({
  storageKeys: z.array(z.string()).max(30),
});

/** Las fotos y la conversión en propiedad de las tasaciones (#12). */
export interface AppraisalJobs {
  readonly deletePhotoFiles: Pick<DeleteAppraisalPhotoFiles, 'execute'>;
  /** Corre con `conversionActor`: crear la propiedad pide un código de la numeración. */
  readonly createProperty: Pick<CreatePropertyFromAppraisal, 'execute'>;
}

function appraisalSubscriptions(
  jobs: AppraisalJobs,
  actors: { readonly actor: Actor; readonly conversionActor: Actor },
  logger: Logger,
): EventSubscription[] {
  const skipped = (event: DeliveredEvent, error: unknown) => {
    logger.error({ eventId: event.id, type: event.type, error }, 'Appraisal job skipped');
  };
  return [
    {
      eventType: 'appraisals.appraisal_photo_deleted',
      name: 'delete-photo-files',
      handle: async (event) => {
        const { storageKeys } = AppraisalPhotoDeletedPayloadSchema.parse(event.payload);
        const result = await jobs.deletePhotoFiles.execute({ storageKeys }, actors.actor);
        if (result.isErr()) skipped(event, result.error);
      },
    },
    {
      eventType: 'appraisals.appraisal_converted',
      name: 'create-property',
      handle: async (event) => {
        const input = CreatePropertyFromAppraisalInputSchema.parse(event.payload);
        const result = await jobs.createProperty.execute(input, actors.conversionActor);
        if (result.isErr()) skipped(event, result.error);
      },
    },
  ];
}

/** Las reglas automáticas de estado y las acciones masivas encoladas (#9). */
export interface OpportunityJobs {
  readonly applyRules: Pick<ApplyOpportunityRules, 'execute'>;
  readonly runBulk: Pick<RunOpportunityBulkOperation, 'execute'>;
}

function opportunitySubscriptions(
  jobs: OpportunityJobs,
  actor: Actor,
  logger: Logger,
): EventSubscription[] {
  const skipped = (event: DeliveredEvent, error: unknown) => {
    logger.error({ eventId: event.id, type: event.type, error }, 'Opportunity job skipped');
  };
  const rule = (
    eventType:
      | 'clients.opportunity_reassigned'
      | 'clients.opportunity_request_added'
      | 'clients.opportunity_listings_featured'
      | 'clients.opportunity_created',
  ): EventSubscription => ({
    eventType,
    name: 'apply-rules',
    handle: async (event) => {
      const payload = RulePayloadSchema.parse(event.payload);
      const trigger = ((): OpportunityRuleEvent['trigger'] => {
        switch (eventType) {
          case 'clients.opportunity_reassigned':
            return { kind: 'assigned', toAgentId: payload.toAgentId ?? undefined };
          case 'clients.opportunity_request_added':
            return { kind: 'request_added' };
          case 'clients.opportunity_listings_featured':
            return { kind: 'listings_featured' };
          case 'clients.opportunity_created':
            return { kind: 'created' };
        }
      })();
      const result = await jobs.applyRules.execute(
        { eventId: event.id, opportunityId: payload.opportunityId, trigger },
        actor,
      );
      if (result.isErr()) skipped(event, result.error);
    },
  });
  const sendRule = (
    eventType: 'clients.listings_sent' | 'clients.listing_reacted',
  ): EventSubscription => ({
    eventType,
    name: 'apply-rules',
    handle: async (event) => {
      const { opportunityId, reaction } = SendPayloadSchema.parse(event.payload);
      if (opportunityId === undefined || opportunityId === null) return;
      if (eventType === 'clients.listing_reacted' && reaction === undefined) {
        throw new Error(`Reaction missing in event ${event.id}`);
      }
      const trigger: OpportunityRuleEvent['trigger'] =
        reaction === undefined ? { kind: 'listings_sent' } : { kind: 'listing_reacted', reaction };
      const result = await jobs.applyRules.execute(
        { eventId: event.id, opportunityId, trigger },
        actor,
      );
      if (result.isErr()) skipped(event, result.error);
    },
  });
  return [
    rule('clients.opportunity_reassigned'),
    rule('clients.opportunity_request_added'),
    rule('clients.opportunity_listings_featured'),
    rule('clients.opportunity_created'),
    sendRule('clients.listings_sent'),
    sendRule('clients.listing_reacted'),
    {
      eventType: 'clients.opportunity_bulk_requested',
      name: 'run-bulk',
      handle: async (event) => {
        const { operationId } = BulkPayloadSchema.parse(event.payload);
        const result = await jobs.runBulk.execute({ operationId }, actor);
        if (result.isErr()) skipped(event, result.error);
      },
    },
  ];
}

/**
 * El cruce del stock con los seguimientos automáticos (#106): cada guardado de una propiedad puede
 * ser una nueva para alguna búsqueda (se juntan los de un minuto), y cada cambio de precio puede
 * ser una baja.
 */
function followUpSubscriptions(
  match: Pick<MatchFollowUps, 'execute'>,
  actor: Actor,
  logger: Logger,
): EventSubscription[] {
  const run = async (event: DeliveredEvent, input: Parameters<MatchFollowUps['execute']>[0]) => {
    const result = await match.execute(input, actor);
    if (result.isErr()) {
      logger.error({ eventId: event.id, error: result.error }, 'Follow-up matching skipped');
    }
  };
  return [
    {
      eventType: 'properties.property_changed',
      name: 'match-follow-ups',
      throttleSeconds: 60,
      handle: async (event) => {
        const { propertyId } = PropertyPayloadSchema.parse(event.payload);
        await run(event, { propertyId, trigger: { kind: 'listing_changed' } });
      },
    },
    {
      eventType: 'properties.property_price_changed',
      name: 'match-follow-up-price-drops',
      handle: async (event) => {
        const payload = PriceChangedPayloadSchema.parse(event.payload);
        await run(event, {
          propertyId: payload.propertyId,
          trigger: {
            kind: 'price_changed',
            operation: payload.operation,
            oldPriceCents: payload.oldPriceCents,
            newPriceCents: payload.newPriceCents,
          },
        });
      },
    },
  ];
}

/**
 * Cada módulo que guarda el ID de un cliente borra o desvincula lo suyo cuando se suprimen sus
 * datos (Ley 25.326). Lo de clients ya se borró en la misma transacción que la constancia.
 */
export interface ErasureJobs {
  readonly appraisals: Pick<EraseClientAppraisals, 'execute'>;
  readonly conversations: Pick<EraseClientConversations, 'execute'>;
  readonly properties: Pick<UnlinkErasedClients, 'execute'>;
  readonly favorites: Pick<RemoveErasedClientFavorites, 'execute'>;
  readonly notifications: Pick<RemoveErasedClientNotifications, 'execute'>;
}

/**
 * Cada módulo que guarda el ID de un cliente pasa lo suyo al contacto que queda cuando se unifican
 * dos. Lo de clients ya se movió en la misma transacción que la unificación.
 */
export interface MergeJobs {
  readonly appraisals: Pick<MoveMergedClientAppraisals, 'execute'>;
  readonly conversations: Pick<MoveMergedClientConversations, 'execute'>;
  readonly properties: Pick<MoveMergedClientLinks, 'execute'>;
  readonly favorites: Pick<MoveMergedClientFavorites, 'execute'>;
  readonly notifications: Pick<MoveMergedClientNotifications, 'execute'>;
}

/**
 * Lo que guarda una copia de la sucursal del dueño se mueve con él cuando cambia de sucursal (#221).
 */
export interface BranchChangeJobs {
  readonly clients: Pick<MoveAgentBranchRecords, 'execute'>;
  readonly properties: Pick<MoveProducerBranchRecords, 'execute'>;
}

/** La reasignación de cartera (#248): cada módulo pasa lo suyo e identity cierra la corrida. */
export interface PortfolioJobs {
  readonly clients: Pick<ReassignAgentPortfolio, 'execute'>;
  readonly properties: Pick<ReassignProducerPortfolio, 'execute'>;
  readonly recordPart: Pick<RecordPortfolioReassignmentPart, 'execute'>;
}

/**
 * Lo que traen las reasignaciones de clients. Quién asignó y la consulta que la provocó faltan en
 * los eventos de antes de las notificaciones; un agente vacío llega como `null` o no llega.
 */
const AssignmentPayloadSchema = z.object({
  clientId: z.uuid(),
  fromAgentId: z.string().nullish(),
  toAgentId: z.string().nullish(),
  assignedBy: z.string().nullish(),
  inquiryId: z.string().nullish(),
  portfolioReassignmentId: z.string().nullish(),
});
const InquiryAssignedPayloadSchema = z.object({
  inquiryId: z.uuid(),
  clientId: z.uuid(),
  agentId: z.string().nullish(),
  assignedBy: z.string().nullish(),
});

/** Pasó el plazo de su estado (#272): se le avisa a su asesor. */
const OpportunityOverduePayloadSchema = z.object({
  opportunityId: z.uuid(),
  clientId: z.uuid(),
  agentId: z.string().min(1),
});

const SearchSubscribedPayloadSchema = z.object({
  savedSearchId: z.uuid(),
  clientId: z.uuid(),
  agentId: z.string().nullish(),
});

/**
 * Le avisa al agente nuevo, en la campana, que le asignaron un contacto, una oportunidad o una
 * consulta, y al asesor de un contacto que se suscribió a una búsqueda desde la web.
 */
function notificationSubscriptions(
  notify: Pick<NotifyAssignment, 'execute'>,
  actor: Actor,
  logger: Logger,
): EventSubscription[] {
  const run = async (event: DeliveredEvent, input: NotifyAssignmentInput) => {
    const result = await notify.execute(input, actor);
    if (result.isErr()) {
      logger.error({ eventId: event.id, error: result.error }, 'Assignment notification skipped');
    }
  };
  const optional = (value: string | null | undefined) => value ?? undefined;
  const reassignment = (
    event: DeliveredEvent,
    payload: z.infer<typeof AssignmentPayloadSchema>,
    subject:
      | { readonly type: 'client.assigned' }
      | { readonly type: 'opportunity.assigned'; readonly opportunityId: string },
  ): NotifyAssignmentInput => ({
    sourceEventId: event.id,
    type: subject.type,
    entityId: subject.type === 'client.assigned' ? payload.clientId : subject.opportunityId,
    clientId: payload.clientId,
    fromAgentId: optional(payload.fromAgentId),
    toAgentId: optional(payload.toAgentId),
    assignedBy: optional(payload.assignedBy),
    inquiryId: optional(payload.inquiryId),
    portfolioReassignmentId: optional(payload.portfolioReassignmentId),
    occurredAt: event.occurredAt,
  });
  return [
    {
      eventType: 'clients.client_reassigned',
      name: 'notify-assignee',
      handle: async (event) => {
        const payload = AssignmentPayloadSchema.parse(event.payload);
        await run(event, reassignment(event, payload, { type: 'client.assigned' }));
      },
    },
    {
      eventType: 'clients.opportunity_reassigned',
      name: 'notify-assignee',
      handle: async (event) => {
        const payload = AssignmentPayloadSchema.extend({ opportunityId: z.uuid() }).parse(
          event.payload,
        );
        await run(
          event,
          reassignment(event, payload, {
            type: 'opportunity.assigned',
            opportunityId: payload.opportunityId,
          }),
        );
      },
    },
    {
      eventType: 'clients.inquiry_assigned',
      name: 'notify-assignee',
      handle: async (event) => {
        const payload = InquiryAssignedPayloadSchema.parse(event.payload);
        await run(event, {
          sourceEventId: event.id,
          type: 'inquiry.assigned',
          entityId: payload.inquiryId,
          clientId: payload.clientId,
          toAgentId: optional(payload.agentId),
          assignedBy: optional(payload.assignedBy),
          occurredAt: event.occurredAt,
        });
      },
    },
    {
      // Venció el plazo de su estado (#272): lo marcó el sistema, así que siempre se avisa.
      eventType: 'clients.opportunity_overdue',
      name: 'notify-assignee',
      handle: async (event) => {
        const payload = OpportunityOverduePayloadSchema.parse(event.payload);
        await run(event, {
          sourceEventId: event.id,
          type: 'opportunity.overdue',
          entityId: payload.opportunityId,
          clientId: payload.clientId,
          toAgentId: payload.agentId,
          occurredAt: event.occurredAt,
        });
      },
    },
    {
      // Se suscribió desde la web (#208): lo hizo el contacto, así que siempre se avisa al asesor.
      eventType: 'clients.search_subscribed',
      name: 'notify-assignee',
      handle: async (event) => {
        const payload = SearchSubscribedPayloadSchema.parse(event.payload);
        await run(event, {
          sourceEventId: event.id,
          type: 'search.subscribed',
          entityId: payload.savedSearchId,
          clientId: payload.clientId,
          toAgentId: optional(payload.agentId),
          occurredAt: event.occurredAt,
        });
      },
    },
  ];
}

/** Los jobs de la ficha de propiedad (#6): variantes de fotos, limpieza del storage y PDF. */
export interface PropertyJobs {
  readonly generateMediaVariants: Pick<GenerateMediaVariants, 'execute'>;
  readonly generateReservedCover: Pick<GenerateReservedCover, 'execute'>;
  readonly requestReservedCovers: Pick<RequestReservedCovers, 'execute'>;
  readonly deleteStoredMediaFiles: Pick<DeleteStoredMediaFiles, 'execute'>;
  readonly renderDocument: Pick<RenderPropertyDocument, 'execute'>;
  readonly renderListDocument: Pick<RenderPropertyListDocument, 'execute'>;
}

function propertySubscriptions(
  jobs: PropertyJobs,
  actor: Actor,
  logger: Logger,
): EventSubscription[] {
  const skipped = (event: DeliveredEvent, error: unknown) => {
    logger.error({ eventId: event.id, type: event.type, error }, 'Property job skipped');
  };
  return [
    {
      eventType: 'properties.media_variants_requested',
      name: 'generate-variants',
      handle: async (event) => {
        const { mediaId } = MediaPayloadSchema.parse(event.payload);
        const result = await jobs.generateMediaVariants.execute({ mediaId }, actor);
        if (result.isErr()) skipped(event, result.error);
      },
    },
    {
      eventType: 'properties.reserved_cover_requested',
      name: 'generate-reserved-cover',
      handle: async (event) => {
        const { mediaId } = MediaPayloadSchema.parse(event.payload);
        const result = await jobs.generateReservedCover.execute({ mediaId }, actor);
        if (result.isErr()) skipped(event, result.error);
      },
    },
    {
      // Al reservar, si a la portada le falta su versión "Reservado" (propiedades de antes), se pide.
      eventType: 'properties.property_status_changed',
      name: 'ensure-reserved-cover',
      handle: async (event) => {
        const { propertyId, to } = StatusChangedPayloadSchema.parse(event.payload);
        if (to !== 'reserved') return;
        const result = await jobs.requestReservedCovers.execute({ propertyId }, actor);
        if (result.isErr()) skipped(event, result.error);
      },
    },
    {
      // Cambió el banner "Reservado" en Mi empresa: se regeneran todas las portadas.
      eventType: 'settings.company_settings_changed',
      name: 'regenerate-reserved-covers',
      expireInSeconds: 60 * 60,
      handle: async (event) => {
        const { section } = SettingsSectionPayloadSchema.parse(event.payload);
        if (section !== 'reserved_banner') return;
        const result = await jobs.requestReservedCovers.execute({ all: true }, actor);
        if (result.isErr()) skipped(event, result.error);
      },
    },
    {
      eventType: 'properties.media_deleted',
      name: 'delete-files',
      handle: async (event) => {
        const { storageKeys } = MediaDeletedPayloadSchema.parse(event.payload);
        const result = await jobs.deleteStoredMediaFiles.execute({ storageKeys }, actor);
        if (result.isErr()) skipped(event, result.error);
      },
    },
    {
      eventType: 'properties.document_requested',
      name: 'render-document',
      handle: async (event) => {
        const { documentId } = DocumentPayloadSchema.parse(event.payload);
        const result = await jobs.renderDocument.execute({ documentId }, actor);
        if (result.isErr()) skipped(event, result.error);
      },
    },
    {
      eventType: 'properties.list_document_requested',
      name: 'render-list-document',
      handle: async (event) => {
        const { documentId } = DocumentPayloadSchema.parse(event.payload);
        const result = await jobs.renderListDocument.execute({ documentId }, actor);
        if (result.isErr()) skipped(event, result.error);
      },
    },
  ];
}

/** Las revalidaciones de la web: de una propiedad y de un emprendimiento. */
export interface SiteRevalidation {
  readonly property: Pick<RevalidatePublicProperty, 'execute'>;
  readonly development: Pick<RevalidatePublicDevelopment, 'execute'>;
}

/**
 * La web cachea fichas y listados hasta que el sistema le avisa (ADR 0023): cada cambio de una
 * propiedad, de un emprendimiento o de sus galerías la revalida. Los cambios de las unidades
 * llegan como cambios de propiedades: la web los aplica también a la ficha del emprendimiento.
 */
function publicSiteSubscriptions(
  revalidate: SiteRevalidation,
  actor: Actor,
  logger: Logger,
): EventSubscription[] {
  const run = async (
    event: DeliveredEvent,
    owner: { readonly propertyId: string } | { readonly developmentId: string },
  ) => {
    const result =
      'propertyId' in owner
        ? await revalidate.property.execute(owner, actor)
        : await revalidate.development.execute(owner, actor);
    if (result.isErr()) {
      logger.error({ eventId: event.id, error: result.error }, 'Site revalidation skipped');
    }
  };
  const media = (
    eventType: 'properties.media_changed' | 'properties.media_deleted',
  ): EventSubscription => ({
    eventType,
    name: 'revalidate-site',
    handle: async (event) => {
      const owner = MediaOwnerPayloadSchema.parse(event.payload);
      await run(
        event,
        owner.ownerKind === 'property'
          ? { propertyId: owner.ownerId }
          : { developmentId: owner.ownerId },
      );
    },
  });
  return [
    {
      eventType: 'properties.property_changed',
      name: 'revalidate-site',
      handle: async (event) => {
        await run(event, { propertyId: PropertyPayloadSchema.parse(event.payload).propertyId });
      },
    },
    media('properties.media_changed'),
    media('properties.media_deleted'),
    {
      eventType: 'properties.development_changed',
      name: 'revalidate-site',
      handle: async (event) => {
        await run(event, {
          developmentId: DevelopmentPayloadSchema.parse(event.payload).developmentId,
        });
      },
    },
  ];
}

/**
 * Difusión en portales (#14): cada cambio de una propiedad, de un emprendimiento, de sus unidades o
 * de sus fotos llega a sus avisos.
 */
export interface PortalJobs {
  readonly requestSync: Pick<RequestListingSync, 'execute'>;
  /** Pide sincronizar todo lo publicado: cambió algo que entra en todos los avisos. */
  readonly requestAll: Pick<RequestAllListingsSync, 'execute'>;
  readonly sync: Pick<SyncListing, 'execute'>;
  /**
   * El emprendimiento de una unidad, para reenviar su aviso cuando cambian sus fotos
   * (`GetPropertySummaries`).
   */
  readonly propertySummaries: {
    execute(
      input: { readonly ids: string[] },
      actor: Actor,
    ): Promise<
      Result<readonly { readonly developmentId: string | undefined }[], { readonly type: string }>
    >;
  };
  readonly pullLeads: Pick<PullPortalLeads, 'execute'>;
  readonly reconcile: Pick<ReconcileListings, 'execute'>;
  /** La conciliación de un aviso que el portal avisó que cambió. */
  readonly reconcileOne: Pick<ReconcileListing, 'execute'>;
  readonly observeCreated: Pick<ObserveCreatedListing, 'execute'>;
  /** Cierra los avisos de una cuenta que se pidió desconectar, y después la desconecta. */
  readonly closeAccountListings: Pick<CloseAccountListings, 'execute'>;
  /** `system:portal-sync`: sincroniza y lee la propiedad, su sucursal y Mi empresa. */
  readonly actor: Actor;
}

const ListingPayloadSchema = z.object({ listingId: z.uuid() });
const CreatedPayloadSchema = ListingPayloadSchema.extend({
  externalAccountId: z.string().min(1),
  externalId: z.string().min(1),
});
/**
 * Lo que trae `property_changed` para los portales: la propiedad y, si es una unidad, sus
 * emprendimientos (los eventos de antes no los traen).
 */
const UnitPayloadSchema = z.object({
  propertyId: z.uuid(),
  developmentIds: z.array(z.uuid()).default([]),
});
const DevelopmentPayloadSchema = z.object({ developmentId: z.uuid() });
const PortalPayloadSchema = z.object({ portal: z.enum(PORTALS) });
const SettingsSectionPayloadSchema = z.object({ section: z.string() });
/**
 * Las secciones de Mi empresa que entran en los avisos: la URL de la ficha en la web (general) y el
 * pie de la descripción (portales).
 */
const LISTED_SETTINGS_SECTIONS: readonly string[] = ['general', 'portals'];

/** Los portales que traen consultas a la bandeja (hoy, Zonaprop). */
const LEAD_PORTALS = PORTALS.filter((portal) => PORTAL_CATALOG[portal].leadChannel !== undefined);

/**
 * Procesa todos los portales antes de informar fallas parciales al scheduler.
 */
export async function pullPortalLeads(jobs: PortalJobs, logger: Logger): Promise<void> {
  const failures: string[] = [];
  for (const portal of LEAD_PORTALS) {
    const result = await jobs.pullLeads.execute({ portal }, jobs.actor);
    if (result.isErr()) {
      logger.error({ portal, error: result.error }, 'Portal leads pull failed');
      failures.push(`${portal} (${result.error.type})`);
      continue;
    }
    const { rejections, ...counts } = result.value;
    if (counts.rejected > 0) failures.push(`${portal} (${counts.rejected} rechazadas)`);
    if (counts.received > 0 || counts.rejected > 0) {
      logger.info({ portal, ...counts }, 'Portal leads pulled');
    }
    // Un contacto que no entró: el ID del portal y el motivo, para buscarlo allá (sin sus datos).
    for (const rejection of rejections) {
      logger.warn({ portal, ...rejection }, 'Portal lead rejected by the inbox');
    }
  }
  if (failures.length) throw new Error(`Falló la recepción de consultas en ${failures.join(', ')}`);
}

/**
 * El resumen diario de los seguimientos automáticos (#106). Un contacto al que no le salió el email
 * se loguea con su ID (sin sus datos) y se reintenta al día siguiente.
 */
export async function sendFollowUpDigests(
  digests: Pick<SendFollowUpDigests, 'execute'>,
  actor: Actor,
  logger: Logger,
): Promise<void> {
  const result = await digests.execute(actor);
  if (result.isErr()) {
    logger.error({ error: result.error }, 'Follow-up digests not sent');
    return;
  }
  const { failures, ...counts } = result.value;
  logger.info({ ...counts, failed: failures.length }, 'Follow-up digests sent');
  for (const failure of failures) {
    logger.error(failure, 'Follow-up digest failed');
  }
}

/**
 * Borra las suscripciones a búsquedas desde la web que vencieron sin confirmar (#208): corre con el
 * resumen diario.
 */
export async function purgeExpiredSearchSubscriptions(
  purge: Pick<PurgeExpiredSearchSubscriptions, 'execute'>,
  actor: Actor,
  logger: Logger,
): Promise<void> {
  const result = await purge.execute(actor);
  if (result.isErr()) {
    logger.error({ error: result.error }, 'Expired search subscriptions not purged');
    return;
  }
  logger.info(result.value, 'Expired search subscriptions purged');
}

/**
 * Marca vencidas las oportunidades que pasaron el plazo de su estado (#272): cada una avisa a su
 * asesor en la campana.
 */
export async function flagOverdueOpportunities(
  flag: Pick<FlagOverdueOpportunities, 'execute'>,
  actor: Actor,
  logger: Logger,
): Promise<void> {
  const result = await flag.execute(actor);
  if (result.isErr()) {
    logger.error({ error: result.error }, 'Overdue opportunities not flagged');
    return;
  }
  if (result.value.flagged > 0) logger.info(result.value, 'Overdue opportunities flagged');
}

const RECONCILED_PORTALS = PORTALS.filter((portal) => PORTAL_CATALOG[portal].reconciles);

/**
 * La conciliación diaria: refleja en las publicaciones lo que cada portal venció, cerró o pausó por
 * moderación. Un portal que no responde se loguea y se vuelve a intentar al día siguiente. Una
 * conciliación parcial (avisos que el portal no informó bien) se loguea como error, sin reintentar el
 * job: lo que sí se leyó ya está aplicado.
 */
export async function reconcilePortalListings(jobs: PortalJobs, logger: Logger): Promise<void> {
  const failures: string[] = [];
  for (const portal of RECONCILED_PORTALS) {
    const result = await jobs.reconcile.execute({ portal }, jobs.actor);
    if (result.isErr()) {
      logger.error({ portal, error: result.error }, 'Portal listings reconciliation failed');
      failures.push(`${portal} (${result.error.type})`);
      continue;
    }
    if (result.value.unread > 0) {
      // Parcial: el portal respondió, pero no informó bien algunos avisos. Quedan como estaban y
      // se vuelven a pedir mañana; si se repite (un aviso de otra cuenta), se ve en Logs de errores.
      logger.error({ portal, ...result.value }, 'Portal listings reconciliation was partial');
      continue;
    }
    logger.info({ portal, ...result.value }, 'Portal listings reconciled');
  }
  if (failures.length) throw new Error(`Falló la conciliación en ${failures.join(', ')}`);
}

function portalSubscriptions(jobs: PortalJobs, logger: Logger): EventSubscription[] {
  const requestSync = async (
    event: DeliveredEvent,
    owner: { readonly propertyId: string } | { readonly developmentId: string },
  ) => {
    const result = await jobs.requestSync.execute(owner, jobs.actor);
    if (result.isErr()) {
      logger.error({ eventId: event.id, error: result.error }, 'Portal sync request skipped');
    }
  };
  const requestAll = async (event: DeliveredEvent) => {
    const result = await jobs.requestAll.execute({}, jobs.actor);
    if (result.isErr()) {
      logger.error({ eventId: event.id, error: result.error }, 'Portal sync request skipped');
    }
  };
  const media = (
    eventType: 'properties.media_changed' | 'properties.media_deleted',
  ): EventSubscription => ({
    eventType,
    name: 'sync-portal-listings',
    handle: async (event) => {
      const owner = MediaOwnerPayloadSchema.parse(event.payload);
      if (owner.ownerKind === 'development') {
        await requestSync(event, { developmentId: owner.ownerId });
        return;
      }
      await requestSync(event, { propertyId: owner.ownerId });
      // Las fotos de una unidad van en el aviso de su emprendimiento (el evento no lo trae).
      const summary = await jobs.propertySummaries.execute({ ids: [owner.ownerId] }, jobs.actor);
      if (summary.isErr()) {
        logger.error({ eventId: event.id, error: summary.error }, 'Unit development lookup failed');
        return;
      }
      const developmentId = summary.value[0]?.developmentId;
      if (developmentId !== undefined) await requestSync(event, { developmentId });
    },
  });
  return [
    {
      // Una unidad que cambia también cambia el aviso de su emprendimiento.
      eventType: 'properties.property_changed',
      name: 'sync-portal-listings',
      handle: async (event) => {
        const { propertyId, developmentIds } = UnitPayloadSchema.parse(event.payload);
        await requestSync(event, { propertyId });
        for (const developmentId of developmentIds) await requestSync(event, { developmentId });
      },
    },
    {
      eventType: 'properties.development_changed',
      name: 'sync-portal-listings',
      handle: async (event) => {
        const { developmentId } = DevelopmentPayloadSchema.parse(event.payload);
        await requestSync(event, { developmentId });
      },
    },
    media('properties.media_changed'),
    media('properties.media_deleted'),
    {
      // El contacto de la sucursal va en los avisos.
      eventType: 'identity.branch_updated',
      name: 'sync-portal-listings',
      handle: async (event) => {
        await requestAll(event);
      },
    },
    {
      eventType: 'settings.company_settings_changed',
      name: 'sync-portal-listings',
      handle: async (event) => {
        const { section } = SettingsSectionPayloadSchema.parse(event.payload);
        if (LISTED_SETTINGS_SECTIONS.includes(section)) await requestAll(event);
      },
    },
    // Una lectura después del intervalo de cierres tempranos y otra a los cinco minutos.
    // Ninguna usa la cola de sincronización ni reintenta si el portal limita las consultas.
    ...[120, 300].map((delaySeconds): EventSubscription => ({
      eventType: 'portals.mercadolibre_listing_created',
      name: 'observe-' + String(delaySeconds),
      delaySeconds,
      retryLimit: 0,
      handle: async (event) => {
        const payload = CreatedPayloadSchema.parse(event.payload);
        const result = await jobs.observeCreated.execute(
          { ...payload, createdAt: event.occurredAt, delaySeconds },
          jobs.actor,
        );
        const details = {
          eventId: event.id,
          listingId: payload.listingId,
          externalId: payload.externalId,
          delaySeconds,
        };
        if (result.isErr()) {
          logger.warn({ ...details, error: result.error.type }, 'MercadoLibre observation failed');
          return;
        }
        logger.info({ ...details, outcome: result.value }, 'MercadoLibre observation finished');
      },
    })),
    {
      eventType: 'portals.listing_sync_requested',
      name: 'sync-listing',
      handle: async (event) => {
        const { listingId } = ListingPayloadSchema.parse(event.payload);
        const result = await jobs.sync.execute({ listingId }, jobs.actor);
        if (result.isErr()) {
          logger.error({ eventId: event.id, error: result.error }, 'Listing sync skipped');
          return;
        }
        // El portal no respondió: el error queda en la publicación y la cola reintenta con backoff.
        if (result.value === 'retry')
          throw new Error(`Portal unavailable for listing ${listingId}`);
      },
    },
    {
      // El portal avisó que cambió un aviso: se lee cómo quedó (no lo que trajo el aviso).
      eventType: 'portals.listing_changed_on_portal',
      name: 'reconcile-listing',
      // El aviso no viene firmado: una ráfaga sobre el mismo aviso se junta en una lectura por
      // minuto, para no gastar la cuota de la API del portal.
      throttleSeconds: 60,
      handle: async (event) => {
        const { listingId } = ListingPayloadSchema.parse(event.payload);
        const result = await jobs.reconcileOne.execute({ listingId }, jobs.actor);
        if (result.isErr()) {
          logger.error({ eventId: event.id, error: result.error }, 'Listing reconciliation failed');
          // El portal no respondió: la cola reintenta (la conciliación diaria también lo cubre).
          if (result.error.type === 'PortalUnavailable') {
            throw new Error(`Portal unavailable while reconciling listing ${listingId}`);
          }
        }
      },
    },
    {
      // Se pidió desconectar una cuenta cerrando sus avisos: se cierran y después se desconecta.
      eventType: 'portals.account_closing_requested',
      name: 'close-account-listings',
      handle: async (event) => {
        const { portal } = PortalPayloadSchema.parse(event.payload);
        const result = await jobs.closeAccountListings.execute({ portal }, jobs.actor);
        if (result.isErr()) {
          logger.error(
            { eventId: event.id, error: result.error },
            'Account listings close skipped',
          );
          return;
        }
        const details = { eventId: event.id, portal, ...result.value };
        // El portal no respondió con algún aviso: la cola reintenta (los cerrados ya no están vivos).
        if (result.value.retry > 0) {
          throw new Error(`Portal unavailable while closing ${portal} listings`);
        }
        if (result.value.failed > 0) {
          logger.error(details, 'Portal rejected closing some listings: account kept connected');
          return;
        }
        logger.info(details, 'Account listings closed and account disconnected');
      },
    },
    {
      // El portal avisó que llegó un contacto: se leen sus contactos (no lo que trajo el aviso).
      eventType: 'portals.leads_arrived',
      name: 'pull-portal-leads',
      // El aviso del portal no viene firmado: una ráfaga se junta en una lectura por minuto.
      throttleSeconds: 60,
      handle: async (event) => {
        const { portal } = PortalPayloadSchema.parse(event.payload);
        const result = await jobs.pullLeads.execute({ portal }, jobs.actor);
        if (result.isErr()) {
          logger.error({ eventId: event.id, error: result.error }, 'Portal leads pull failed');
          if (result.error.type === 'PortalUnavailable') {
            throw new Error(`Portal unavailable while pulling ${portal} leads`);
          }
        }
      },
    },
  ];
}

/** La actividad de la ficha del cliente (#8): consultas y conversaciones del agente de IA. */
function activitySubscriptions(
  recordActivity: Pick<RecordClientActivity, 'execute'>,
  actor: Actor,
  logger: Logger,
): EventSubscription[] {
  const skipped = (event: DeliveredEvent, error: unknown) => {
    logger.error({ eventId: event.id, type: event.type, error }, 'Client activity skipped');
  };
  const opportunity = (
    eventType: 'clients.opportunity_created' | 'clients.opportunity_request_added',
  ): EventSubscription => ({
    eventType,
    name: 'record-activity',
    handle: async (event) => {
      const payload = OpportunityPayloadSchema.parse(event.payload);
      const result = await recordActivity.execute(
        { id: event.id, type: eventType, occurredAt: event.occurredAt, payload },
        actor,
      );
      if (result.isErr()) skipped(event, result.error);
    },
  });
  return [
    opportunity('clients.opportunity_created'),
    opportunity('clients.opportunity_request_added'),
    {
      eventType: 'conversations.conversation_linked_to_client',
      name: 'record-activity',
      handle: async (event) => {
        const payload = ConversationLinkedPayloadSchema.parse(event.payload);
        const result = await recordActivity.execute(
          {
            id: event.id,
            type: 'conversations.conversation_linked_to_client',
            occurredAt: event.occurredAt,
            payload,
          },
          actor,
        );
        if (result.isErr()) skipped(event, result.error);
      },
    },
  ];
}

/** La supresión de datos de un cliente (#8): cada módulo borra lo suyo. */
function erasureSubscriptions(
  jobs: ErasureJobs,
  actor: Actor,
  logger: Logger,
): EventSubscription[] {
  const erase = (
    name: string,
    useCase: {
      execute(input: { clientIds: string[] }, actor: Actor): Promise<{ isErr(): boolean }>;
    },
  ): EventSubscription => ({
    eventType: 'clients.client_erased',
    name,
    handle: async (event) => {
      const { erasedClientIds } = ErasedPayloadSchema.parse(event.payload);
      const result = await useCase.execute({ clientIds: erasedClientIds }, actor);
      if (result.isErr()) logger.error({ eventId: event.id, name }, 'Client erasure skipped');
    },
  });
  return [
    erase('erase-conversations', jobs.conversations),
    erase('unlink-properties', jobs.properties),
    erase('remove-favorites', jobs.favorites),
    erase('erase-appraisals', jobs.appraisals),
    erase('remove-notifications', jobs.notifications),
  ];
}

/** La unificación de dos contactos (#8): cada módulo pasa lo suyo al que queda. */
function mergeSubscriptions(jobs: MergeJobs, actor: Actor, logger: Logger): EventSubscription[] {
  const move = (
    name: string,
    useCase: {
      execute(
        input: { clientId: string; mergedClientId: string },
        actor: Actor,
      ): Promise<{ isErr(): boolean }>;
    },
  ): EventSubscription => ({
    eventType: 'clients.clients_merged',
    name,
    handle: async (event) => {
      const payload = MergedPayloadSchema.parse(event.payload);
      const result = await useCase.execute(payload, actor);
      if (result.isErr()) logger.error({ eventId: event.id, name }, 'Client merge skipped');
    },
  });
  return [
    move('move-conversations', jobs.conversations),
    move('move-properties', jobs.properties),
    move('move-favorites', jobs.favorites),
    move('move-appraisals', jobs.appraisals),
    move('move-notifications', jobs.notifications),
  ];
}

/** El cambio de sucursal de un usuario (#221): cada módulo mueve lo suyo a la sucursal nueva. */
function branchChangeSubscriptions(
  jobs: BranchChangeJobs,
  actor: Actor,
  logger: Logger,
): EventSubscription[] {
  const move = (
    name: string,
    useCase: {
      execute(
        input: { userId: string; fromBranchId: string; toBranchId: string },
        actor: Actor,
      ): Promise<{ isErr(): boolean }>;
    },
  ): EventSubscription => ({
    eventType: 'identity.user_branch_changed',
    name,
    handle: async (event) => {
      const payload = UserBranchChangedPayloadSchema.parse(event.payload);
      const result = await useCase.execute(payload, actor);
      if (result.isErr()) logger.error({ eventId: event.id, name }, 'User branch move skipped');
    },
  });
  return [
    move('move-agent-branch-records', jobs.clients),
    move('move-producer-branch-records', jobs.properties),
  ];
}

/**
 * La reasignación de la cartera de un usuario (#248): cada módulo pasa lo suyo y avisa cuánto pasó;
 * identity lo anota y, con las dos partes, la termina. Un error inesperado se reintenta: los
 * módulos son idempotentes (lo ya pasado no se vuelve a encontrar).
 */
function portfolioSubscriptions(
  jobs: PortfolioJobs,
  actor: Actor,
  logger: Logger,
): EventSubscription[] {
  const move = (
    name: string,
    useCase: PortfolioJobs['clients'] | PortfolioJobs['properties'],
  ): EventSubscription => ({
    eventType: 'identity.portfolio_reassignment_requested',
    name,
    handle: async (event) => {
      const payload = PortfolioReassignmentInputSchema.parse(event.payload);
      const result = await useCase.execute(payload, actor);
      if (result.isErr()) logger.error({ eventId: event.id, name }, 'Portfolio move skipped');
    },
  });
  const record = async (
    event: DeliveredEvent,
    input: Parameters<PortfolioJobs['recordPart']['execute']>[0],
  ) => {
    const result = await jobs.recordPart.execute(input, actor);
    if (result.isErr()) {
      logger.error({ eventId: event.id, error: result.error }, 'Portfolio part not recorded');
    }
  };
  return [
    move('reassign-agent-portfolio', jobs.clients),
    move('reassign-producer-portfolio', jobs.properties),
    {
      eventType: 'clients.agent_portfolio_reassigned',
      name: 'record-portfolio-part',
      handle: async (event) => {
        const { reassignmentId, clients, opportunities, skipped, failure } =
          AgentPortfolioReassignedPayloadSchema.parse(event.payload);
        await record(event, {
          reassignmentId,
          part: 'clients',
          moved: { clients, opportunities },
          skipped,
          ...(failure ? { failure } : {}),
        });
      },
    },
    {
      eventType: 'properties.producer_portfolio_reassigned',
      name: 'record-portfolio-part',
      handle: async (event) => {
        const { reassignmentId, properties, developments, skipped, failure } =
          ProducerPortfolioReassignedPayloadSchema.parse(event.payload);
        await record(event, {
          reassignmentId,
          part: 'properties',
          moved: { properties, developments },
          skipped,
          ...(failure ? { failure } : {}),
        });
      },
    },
  ];
}

function routeInquirySubscription(
  routeInquiry: Pick<RouteInquiry, 'execute'>,
  actor: Actor,
  logger: Logger,
): EventSubscription {
  return {
    eventType: 'clients.inquiry_received',
    name: 'route-inquiry',
    handle: async (event) => {
      const { inquiryId } = InquiryPayloadSchema.parse(event.payload);
      const result = await routeInquiry.execute({ inquiryId }, actor);
      if (result.isErr()) {
        logger.error({ eventId: event.id, error: result.error }, 'Inquiry routing skipped');
      } else if (!result.value.routed) {
        // Queda pendiente en la bandeja: no es un error.
        logger.info({ eventId: event.id, reason: result.value.reason }, 'Inquiry left pending');
      }
    },
  };
}

export function eventSubscriptions(deps: {
  readonly notifyTeam: Pick<NotifyTeamOfOpportunity, 'execute'>;
  readonly recordActivity: Pick<RecordClientActivity, 'execute'>;
  /** Avisarle en la campana al agente al que le asignaron algo. */
  readonly notifyAssignment: Pick<NotifyAssignment, 'execute'>;
  readonly properties: PropertyJobs;
  readonly appraisals: AppraisalJobs;
  readonly erasure: ErasureJobs;
  readonly merge: MergeJobs;
  readonly branchChange: BranchChangeJobs;
  readonly portfolio: PortfolioJobs;
  readonly runImport: Pick<RunClientImport, 'execute'>;
  /** La importación de unidades de un emprendimiento desde Excel (#7). */
  readonly runUnitImport: Pick<RunDevelopmentUnitImport, 'execute'>;
  readonly runPropertyImport: Pick<RunPropertyImport, 'execute'>;
  /** Traer las propiedades desde la API de Tokko (#17): baja miles de fotos, tarda. */
  readonly runTokkoApiPropertyImport: Pick<RunTokkoApiPropertyImport, 'execute'>;
  /** Copiar los usuarios de Tokko (#17): recorre todos sus contactos para hallar a los que ya no están. */
  readonly runTokkoUsersImport: Pick<RunTokkoUsersImport, 'execute'>;
  readonly opportunities: OpportunityJobs;
  /** El cruce del stock con las búsquedas y destacadas con envío automático (#106). */
  readonly matchFollowUps: Pick<MatchFollowUps, 'execute'>;
  /** Avisarle a la web que una propiedad o un emprendimiento cambió (ADR 0023). */
  readonly revalidateSite: SiteRevalidation;
  /**
   * El reparto automático de las consultas que entran: con sus flags, por las chances del
   * emprendimiento (#7) y por las reglas (#10). Sin ellos, quedan pendientes.
   */
  readonly routeInquiry?: Pick<RouteInquiry, 'execute'>;
  /** La difusión en portales (#14), solo con `PORTALS_ENABLED`. */
  readonly portals?: PortalJobs;
  readonly actor: Actor;
  /** El de las importaciones: los contactos y las unidades quedan creados por `system:import`. */
  readonly importActor: Actor;
  /** El que crea la propiedad de una tasación convertida: pide un código de la numeración. */
  readonly conversionActor: Actor;
  readonly logger: Logger;
}): EventSubscription[] {
  const notifyTeam = (
    eventType: 'clients.opportunity_created' | 'clients.opportunity_request_added',
  ): EventSubscription => ({
    eventType,
    name: 'notify-team',
    handle: async (event) => {
      const payload = OpportunityPayloadSchema.parse(event.payload);
      const result = await deps.notifyTeam.execute(
        { id: event.id, type: eventType, occurredAt: event.occurredAt, payload },
        deps.actor,
      );
      if (result.isErr()) {
        deps.logger.error({ eventId: event.id, error: result.error }, 'Team notification skipped');
      }
    },
  });

  return [
    notifyTeam('clients.opportunity_created'),
    notifyTeam('clients.opportunity_request_added'),
    ...propertySubscriptions(deps.properties, deps.actor, deps.logger),
    ...publicSiteSubscriptions(deps.revalidateSite, deps.actor, deps.logger),
    ...appraisalSubscriptions(deps.appraisals, deps, deps.logger),
    ...activitySubscriptions(deps.recordActivity, deps.actor, deps.logger),
    ...erasureSubscriptions(deps.erasure, deps.actor, deps.logger),
    ...mergeSubscriptions(deps.merge, deps.actor, deps.logger),
    ...branchChangeSubscriptions(deps.branchChange, deps.actor, deps.logger),
    ...portfolioSubscriptions(deps.portfolio, deps.actor, deps.logger),
    ...opportunitySubscriptions(deps.opportunities, deps.actor, deps.logger),
    ...followUpSubscriptions(deps.matchFollowUps, deps.actor, deps.logger),
    ...notificationSubscriptions(deps.notifyAssignment, deps.actor, deps.logger),
    {
      eventType: 'clients.import_requested',
      name: 'run-import',
      handle: async (event) => {
        const { importId } = ImportPayloadSchema.parse(event.payload);
        const result = await deps.runImport.execute({ importId }, deps.importActor);
        if (result.isErr()) {
          deps.logger.error({ eventId: event.id, error: result.error }, 'Client import skipped');
        }
      },
    },
    {
      eventType: 'properties.unit_import_requested',
      name: 'run-unit-import',
      handle: async (event) => {
        const { importId } = ImportPayloadSchema.parse(event.payload);
        const result = await deps.runUnitImport.execute({ importId }, deps.importActor);
        if (result.isErr()) {
          deps.logger.error({ eventId: event.id, error: result.error }, 'Unit import skipped');
        }
      },
    },
    {
      eventType: 'properties.import_requested',
      name: 'run-property-import',
      handle: async (event) => {
        const { importId } = ImportPayloadSchema.parse(event.payload);
        const result = await deps.runPropertyImport.execute({ importId }, deps.importActor);
        if (result.isErr()) {
          deps.logger.error({ eventId: event.id, error: result.error }, 'Property import skipped');
        }
      },
    },
    {
      eventType: 'identity.tokko_users_import_requested',
      name: 'run-tokko-users-import',
      // Recorrer los contactos de Tokko de a 50 lleva unos minutos.
      expireInSeconds: TOKKO_USERS_IMPORT_EXPIRE_SECONDS,
      handle: async (event) => {
        const { requestId } = TokkoUsersPayloadSchema.parse(event.payload);
        const result = await deps.runTokkoUsersImport.execute(
          { importId: requestId },
          deps.importActor,
        );
        if (result.isErr()) {
          deps.logger.error(
            { eventId: event.id, error: result.error },
            'Tokko users import failed',
          );
          return;
        }
        deps.logger.info({ eventId: event.id, ...result.value }, 'Tokko users imported');
      },
    },
    {
      eventType: 'properties.tokko_api_import_requested',
      name: 'run-tokko-api-property-import',
      // Bajar las fotos de toda la cartera lleva más que los 15 minutos de pg-boss.
      expireInSeconds: TOKKO_API_IMPORT_EXPIRE_SECONDS,
      handle: async (event) => {
        const { importId } = ImportPayloadSchema.parse(event.payload);
        const result = await deps.runTokkoApiPropertyImport.execute({ importId }, deps.importActor);
        if (result.isErr()) {
          deps.logger.error(
            { eventId: event.id, error: result.error },
            'Tokko API property import skipped',
          );
        }
      },
    },
    ...(deps.routeInquiry
      ? [routeInquirySubscription(deps.routeInquiry, deps.actor, deps.logger)]
      : []),
    ...(deps.portals ? portalSubscriptions(deps.portals, deps.logger) : []),
  ];
}
