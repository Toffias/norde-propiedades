import {
  accessScope,
  canActOn,
  OWNERSHIP_RULES,
  visibilityFilter,
  type OwnedTarget,
} from '../../identity';
import {
  auditAction,
  diffChanges,
  err,
  nextId,
  ok,
  toAuditValue,
  type Actor,
  type AuditState,
  type AuditTarget,
  type IdGenerator,
  type Result,
} from '../../shared';
import type {
  ClientTypeValue,
  ContactChannelValue,
  OpportunityActions,
  OpportunityPipelineRow,
  OpportunityReferralView,
  OpportunityStatusValue,
} from '../contracts';
import type { AssignmentOrigin } from '../domain/assignment-origin';
import { statusChangeActivity } from '../domain/client-activity';
import { maskPhone } from '../domain/contact-masking';
import {
  REFERRAL_RESULTS,
  type CloseOpportunityError,
  type InvalidRemapStageError,
  type MoveToStageError,
  type Opportunity,
  type OpportunityAgent,
  type OpportunityClosedError,
} from '../domain/opportunity';
import type { CloseReasonRef } from '../domain/opportunity-close-reason';
import {
  reachableStages,
  usableCloseReasons,
  type StagePosition,
} from '../domain/opportunity-moves';
import type { StageRef } from '../domain/opportunity-stage';
import { isOpenStatus } from '../domain/opportunity-status';
import { stageTenure } from '../domain/opportunity-tenure';

import { dayRange, masksOwnerContact } from './client-support';
import type { ClientAgents } from './ports/client-agents';
import type { ClientListings } from './ports/client-record-query';
import type { ClientsTransaction, ClientsUnitOfWork } from './ports/clients-transaction';
import type {
  OpportunityFilterCriteria,
  OpportunityPipelineItem,
} from './ports/opportunity-pipeline-query';
import { userNames, userRef } from './record-support';
import { idOf } from './tag-support';

// Lo que comparten el pipeline y las acciones sobre una oportunidad.

export interface OpportunityNotFoundError {
  readonly type: 'OpportunityNotFound';
}

/** Va en el historial de la oportunidad y, por `clientIds`, se suprime con el cliente. */
export function opportunityTarget(action: string, opportunity: Opportunity): AuditTarget {
  return {
    action,
    entityType: 'opportunity',
    entityId: opportunity.id,
    clientIds: [opportunity.clientId],
  };
}

/** Lo que se audita de una oportunidad. Las notas quedan en la actividad del cliente. */
export function opportunityAuditState(opportunity: Opportunity): AuditState {
  const s = opportunity.toSnapshot();
  return {
    clientId: s.clientId,
    originChannel: s.originChannel,
    type: s.type,
    intent: s.intent,
    status: s.status,
    stageId: s.stageId,
    agentId: s.agentId,
    branchId: s.branchId,
    closeReasonId: s.closeReasonId,
    closedAt: s.closedAt?.toISOString(),
    overdueAt: s.overdueAt?.toISOString(),
    partnerName: s.referral.partnerName,
    referredAt: s.referral.referredAt?.toISOString().slice(0, 10),
    referralResult: s.referral.result,
    propertyId: s.propertyId,
    search: toAuditValue(s.search),
  };
}

export async function findOpportunity(
  tx: ClientsTransaction,
  rawId: string,
): Promise<Opportunity | undefined> {
  const id = idOf<'Opportunity'>(rawId);
  return id === undefined ? undefined : tx.opportunities.findById(id);
}

/** Puede ver al menos sus oportunidades. */
export function canReadOpportunities(actor: Actor): boolean {
  return accessScope(actor, OWNERSHIP_RULES.opportunitiesRead) !== undefined;
}

/** Cambiar el estado o cerrar esta oportunidad. */
export function canUpdateOpportunity(actor: Actor, ownership: OwnedTarget): boolean {
  return canActOn(actor, OWNERSHIP_RULES.opportunitiesUpdate, ownership);
}

/** Reasignar esta oportunidad: el permiso y poder verla. */
export function canReassignOpportunity(actor: Actor, ownership: OwnedTarget): boolean {
  return (
    actor.can('opportunities:reassign') &&
    canActOn(actor, OWNERSHIP_RULES.opportunitiesRead, ownership)
  );
}

/** Los catálogos con los que se decide a dónde puede ir cada oportunidad (con tope de dominio). */
export interface OpportunityCatalog {
  readonly stages: readonly StageRef[];
  readonly reasons: readonly CloseReasonRef[];
}

export async function loadOpportunityCatalog(uow: ClientsUnitOfWork): Promise<OpportunityCatalog> {
  return uow.run(async (tx) => {
    // Una transacción es una sola conexión: las consultas van de a una.
    const stages = await tx.stages.findAll();
    const reasons = await tx.closeReasons.findAll();
    return { stages: stages.map((s) => s.ref()), reasons: reasons.map((r) => r.ref()) };
  });
}

/** Qué puede hacer el actor con una oportunidad: permisos más lo que permite el dominio. */
export function opportunityActions(
  actor: Actor,
  opportunity: StagePosition & { readonly ownership: OwnedTarget },
  catalog: OpportunityCatalog,
): OpportunityActions {
  const open = isOpenStatus(opportunity.status);
  const update = open && canUpdateOpportunity(actor, opportunity.ownership);
  return {
    update,
    reassign: open && canReassignOpportunity(actor, opportunity.ownership),
    moveTo: update ? reachableStages(opportunity, catalog.stages).map((s) => s.id) : [],
    closeWith: update
      ? usableCloseReasons(opportunity.status, catalog.reasons, catalog.stages).map((r) => r.id)
      : [],
  };
}

/** Dónde está la oportunidad ahora: antes de moverla, para la actividad del cliente. */
export function stagePositionOf(opportunity: Opportunity): StagePosition {
  return { stageId: opportunity.stageId, status: opportunity.status };
}

/**
 * Guarda la oportunidad con sus cambios de estado, sus eventos y, por cada cambio, la entrada en
 * la actividad del cliente.
 */
export async function saveOpportunity(
  tx: ClientsTransaction,
  opportunity: Opportunity,
  actor: Actor,
  ids: IdGenerator,
  now: Date,
  from: StagePosition,
): Promise<void> {
  const events = opportunity.pullEvents();
  await tx.opportunities.save(opportunity, actor.id);
  await tx.events.publish(events);
  if (events.some((event) => event.type === 'clients.opportunity_status_changed')) {
    await tx.activities.add(
      statusChangeActivity({
        id: ids.next(),
        clientId: opportunity.clientId,
        opportunityId: opportunity.id,
        from,
        to: { stageId: opportunity.stageId, status: opportunity.status },
        actorId: actor.id,
        now,
      }),
      actor.id,
    );
  }
}

/** Con qué se registra un cambio: IDs, el instante y, si lo disparó una regla, el evento. */
export interface OpportunityChangeContext {
  readonly ids: IdGenerator;
  readonly now: Date;
  readonly sourceEventId?: string | undefined;
}

/**
 * Pasa la oportunidad a otro estado abierto y lo guarda: historial, eventos, actividad del cliente
 * y auditoría. Lo usan el cambio individual, el masivo y las reglas automáticas. Devuelve si
 * cambió.
 */
export async function moveOpportunity(
  tx: ClientsTransaction,
  opportunity: Opportunity,
  stage: StageRef,
  actor: Actor,
  context: OpportunityChangeContext,
): Promise<Result<boolean, MoveToStageError>> {
  const before = opportunityAuditState(opportunity);
  const from = stagePositionOf(opportunity);
  const moved = opportunity.moveToStage(stage, {
    id: nextId<'OpportunityStatusChange'>(context.ids),
    now: context.now,
    sourceEventId: context.sourceEventId,
  });
  if (moved.isErr()) return err(moved.error);
  if (!moved.value) return ok(false);
  await saveOpportunity(tx, opportunity, actor, context.ids, context.now, from);
  await tx.audit.record(
    auditAction(
      actor,
      opportunityTarget('opportunity.status_changed', opportunity),
      diffChanges(before, opportunityAuditState(opportunity)),
    ),
  );
  return ok(true);
}

/**
 * La pasa al reemplazo de su estado retirado (#272), aunque esté cerrada, y la guarda: historial,
 * eventos, actividad del cliente y auditoría. Devuelve si cambió.
 */
export async function remapOpportunity(
  tx: ClientsTransaction,
  opportunity: Opportunity,
  stage: StageRef,
  actor: Actor,
  context: OpportunityChangeContext,
): Promise<Result<boolean, InvalidRemapStageError>> {
  const before = opportunityAuditState(opportunity);
  const from = stagePositionOf(opportunity);
  const remapped = opportunity.remapToStage(stage, {
    id: nextId<'OpportunityStatusChange'>(context.ids),
    now: context.now,
  });
  if (remapped.isErr()) return err(remapped.error);
  if (!remapped.value) return ok(false);
  await saveOpportunity(tx, opportunity, actor, context.ids, context.now, from);
  await tx.audit.record(
    auditAction(
      actor,
      opportunityTarget('opportunity.remapped', opportunity),
      diffChanges(before, opportunityAuditState(opportunity)),
    ),
  );
  return ok(true);
}

/** Cierra con un motivo, en un estado de la categoría que le corresponde, y lo guarda. */
export async function closeOpportunityWith(
  tx: ClientsTransaction,
  opportunity: Opportunity,
  closing: { readonly reason: CloseReasonRef; readonly stage: StageRef },
  actor: Actor,
  context: OpportunityChangeContext,
): Promise<Result<void, CloseOpportunityError>> {
  const before = opportunityAuditState(opportunity);
  const from = stagePositionOf(opportunity);
  const closed = opportunity.close(closing.reason, closing.stage, {
    id: nextId<'OpportunityStatusChange'>(context.ids),
    now: context.now,
  });
  if (closed.isErr()) return err(closed.error);
  await saveOpportunity(tx, opportunity, actor, context.ids, context.now, from);
  await tx.audit.record(
    auditAction(
      actor,
      opportunityTarget('opportunity.closed', opportunity),
      diffChanges(before, opportunityAuditState(opportunity)),
    ),
  );
  return ok(undefined);
}

/**
 * La pasa a otro agente (o a ninguno) y a su sucursal, y lo guarda. Devuelve si cambió. `origin`
 * dice si la reasignó la asignación de una consulta o una reasignación de cartera (#248).
 */
export async function reassignOpportunityTo(
  tx: ClientsTransaction,
  opportunity: Opportunity,
  agent: OpportunityAgent,
  actor: Actor,
  now: Date,
  origin: Omit<AssignmentOrigin, 'by'> = {},
): Promise<Result<boolean, OpportunityClosedError>> {
  const before = opportunityAuditState(opportunity);
  const changed = opportunity.assignAgent(agent, now, { ...origin, by: actor.id });
  if (changed.isErr()) return err(changed.error);
  if (!changed.value) return ok(false);
  await tx.opportunities.save(opportunity, actor.id);
  await tx.events.publish(opportunity.pullEvents());
  await tx.audit.record(
    auditAction(
      actor,
      opportunityTarget('opportunity.reassigned', opportunity),
      diffChanges(before, opportunityAuditState(opportunity)),
    ),
  );
  return ok(true);
}

/** Los filtros del pipeline ya validados por el contract. */
export interface ParsedOpportunityFilter {
  readonly q?: string | undefined;
  readonly agentId?: string | undefined;
  readonly branchId?: string | undefined;
  readonly tagId?: string | undefined;
  readonly originChannel?: readonly ContactChannelValue[] | undefined;
  readonly category?: readonly OpportunityStatusValue[] | undefined;
  readonly createdFrom?: string | undefined;
  readonly createdTo?: string | undefined;
  readonly updatedFrom?: string | undefined;
  readonly updatedTo?: string | undefined;
}

/** Traduce los filtros a criterios del puerto: la visibilidad sale de los permisos del actor. */
export function resolveOpportunityFilter(
  filter: ParsedOpportunityFilter,
  actor: Actor,
): OpportunityFilterCriteria {
  return {
    visibility: visibilityFilter(actor, OWNERSHIP_RULES.opportunitiesRead),
    text: filter.q,
    agentId: filter.agentId,
    branchId: filter.branchId,
    tagId: filter.tagId,
    originChannel: filter.originChannel,
    category: filter.category,
    created: dayRange(filter.createdFrom, filter.createdTo),
    updated: dayRange(filter.updatedFrom, filter.updatedTo),
  };
}

function referralView(referral: OpportunityPipelineItem['referral']): OpportunityReferralView {
  return {
    partnerName: referral.partnerName,
    referredAt: referral.referredAt?.toISOString().slice(0, 10),
    result: REFERRAL_RESULTS.find((value) => value === referral.result),
  };
}

function maskedPhone(
  phone: string | undefined,
  clientTypes: readonly ClientTypeValue[],
  actor: Actor,
) {
  const masked = masksOwnerContact(actor, clientTypes);
  return { masked, phone: masked && phone !== undefined ? maskPhone(phone) : phone };
}

/**
 * Las filas de una página: nombres de agentes, propiedades que el actor ve, vigencia, teléfonos de
 * propietarios enmascarados y qué puede hacer con cada una.
 */
export async function toPipelineRows(
  items: readonly OpportunityPipelineItem[],
  deps: { readonly agents: ClientAgents; readonly listings: ClientListings },
  actor: Actor,
  context: { readonly now: Date; readonly catalog: OpportunityCatalog },
): Promise<OpportunityPipelineRow[]> {
  const propertyIds = [
    ...new Set(items.map((item) => item.propertyId).filter((id) => id !== undefined)),
  ];
  const [names, listings] = await Promise.all([
    userNames(
      deps.agents,
      items.map((item) => item.agentId),
    ),
    propertyIds.length === 0
      ? Promise.resolve(new Map<string, { id: string; code: string; title: string }>())
      : deps.listings.summaries(propertyIds, actor),
  ]);

  return items.map((item): OpportunityPipelineRow => {
    const ownership = { ownerId: item.agentId, ownerBranchId: item.branchId };
    const contact = maskedPhone(item.clientPhone, item.clientTypes, actor);
    const listing = item.propertyId === undefined ? undefined : listings.get(item.propertyId);
    const open = isOpenStatus(item.status);
    return {
      id: item.id,
      client: {
        id: item.clientId,
        kind: item.clientKind,
        name: item.clientName,
        phone: contact.phone,
        contactMasked: contact.masked,
      },
      type: item.type,
      intent: item.intent,
      originChannel: item.originChannel,
      status: item.status,
      stageId: item.stageId,
      open,
      propertyId: item.propertyId,
      property: listing && { id: listing.id, code: listing.code, title: listing.title },
      agent: userRef(item.agentId, names),
      statusChangedAt: item.statusChangedAt,
      daysInStage: stageTenure([{ changedAt: item.statusChangedAt }], item.createdAt, context.now)
        .days,
      overdue: open && item.overdueAt !== undefined,
      lastNote: item.lastNote,
      referral: item.status === 'referred_to_partner' ? referralView(item.referral) : undefined,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      can: opportunityActions(
        actor,
        { stageId: item.stageId, status: item.status, ownership },
        context.catalog,
      ),
    };
  });
}
