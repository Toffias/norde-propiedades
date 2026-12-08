import type { OwnedBatch } from '../../shared/domain/owned-batch';
import type { OwnerBranchMove } from '../../shared/domain/owner-branch-move';
import type { Email } from '../../shared/domain/value-objects/email';

import type { Client, ClientId } from './client';
import type { ContactChannel } from './contact-channel';
import type { ClientActivity } from './client-activity';
import type { ClientImport, ClientImportId, ImportRowProblem } from './client-import';
import type { ClientTag, ClientTagGroup, ClientTagGroupId, ClientTagId } from './client-tag';
import type { ContactKeys } from './duplicate-check';
import type { FeaturedListing, FeaturedListingId } from './featured-listing';
import type { FollowUpMatch, FollowUpMatchId } from './follow-up-match';
import type { Inquiry, InquiryId } from './inquiry';
import type { InquiryAssignmentRule, InquiryRuleId } from './inquiry-assignment-rule';
import type { Opportunity, OpportunityId } from './opportunity';
import type {
  OpportunityBulkOperation,
  OpportunityBulkOperationId,
} from './opportunity-bulk-operation';
import type { OpportunityCloseReason, OpportunityCloseReasonId } from './opportunity-close-reason';
import type { OpportunityRules } from './opportunity-settings';
import type { OpportunityStage, OpportunityStageId } from './opportunity-stage';
import type { QuickReply, QuickReplyId } from './quick-reply';
import type { SavedSearch, SavedSearchId } from './saved-search';
import type { SearchSubscription } from './search-subscription';
import type { SharedListing, SharedListingId } from './shared-listing';
import type { TokkoStateMapping } from './tokko-opportunity';

/** Tope de coincidencias que devuelve una búsqueda de duplicados. */
export const MAX_DUPLICATE_CANDIDATES = 10;

export interface ClientRepository {
  /** Incluye los de la papelera. */
  findById(id: ClientId): Promise<Client | undefined>;
  /**
   * Los clientes que tienen alguno de estos teléfonos (por `Phone.matchKey`: el mismo celular con
   * o sin el 9) o emails, en cualquiera de sus teléfonos y emails. Incluye los de la papelera.
   * Como mucho `MAX_DUPLICATE_CANDIDATES`. Dentro de una transacción bloquea esos teléfonos y
   * emails hasta el final: dos contactos a la vez con los mismos datos no registran dos clientes.
   */
  findMatching(contact: ContactKeys): Promise<Client[]>;
  /**
   * Los activos cuyo nombre contiene este (sin distinguir mayúsculas ni acentos), como mucho
   * `MAX_DUPLICATE_CANDIDATES`. El caso de uso confirma cuáles tienen el mismo nombre.
   */
  findByName(name: string): Promise<Client[]>;
  /** `actorId` queda como autor de la fila (`created_by` / `updated_by`). */
  save(client: Client, actorId: string): Promise<void>;
  /** Mueve un lote de los de un dueño a su sucursal nueva (#221). Devuelve los IDs movidos. */
  moveOwnerBranch(move: OwnerBranchMove): Promise<readonly ClientId[]>;
  /** Un lote de los contactos a cargo de un agente, fuera de la papelera (#248). */
  findIdsByAgent(batch: OwnedBatch): Promise<readonly ClientId[]>;
  /** Cuántos clientes se comunicaron por esta identidad del canal (una charla del sitio). */
  countReachedThrough(channel: ContactChannel, externalId: string): Promise<number>;
}

export interface OpportunityRepository {
  findById(id: OpportunityId): Promise<Opportunity | undefined>;
  /**
   * Dentro de una transacción bloquea al cliente hasta el final: dos contactos a la vez no le abren
   * dos oportunidades por lo mismo.
   */
  findOpenByClient(clientId: ClientId): Promise<Opportunity[]>;
  /**
   * Guarda la oportunidad y los cambios de estado pendientes en el historial. `actorId` queda como
   * autor de la fila y de esos cambios.
   */
  save(opportunity: Opportunity, actorId: string): Promise<void>;
  /** Si una regla automática ya aplicó un cambio de estado por este evento. */
  hasStatusChangeFrom(sourceEventId: string): Promise<boolean>;
  /** Mueve un lote de los de un dueño a su sucursal nueva (#221). Devuelve los IDs movidos. */
  moveOwnerBranch(move: OwnerBranchMove): Promise<readonly OpportunityId[]>;
  /** Un lote de las oportunidades abiertas de un agente (#248). */
  findOpenIdsByAgent(batch: OwnedBatch): Promise<readonly OpportunityId[]>;
}

/** Las consultas entrantes (`inquiries`). */
export interface InquiryRepository {
  /** Incluye las borradas. */
  findById(id: InquiryId): Promise<Inquiry | undefined>;
  /**
   * La misma lectura, bloqueando la fila hasta el fin de la transacción: dos asignaciones a la vez
   * no la asignan dos veces.
   */
  findForUpdate(id: InquiryId): Promise<Inquiry | undefined>;
  /** La consulta con ese ID externo en ese canal, si ya entró (incluye las borradas). */
  findByExternal(channel: string, externalId: string): Promise<Inquiry | undefined>;
  /** De esos IDs externos del canal, los que ya entraron (incluye las borradas). */
  findReceived(channel: string, externalIds: readonly string[]): Promise<readonly string[]>;
  /**
   * Inserta una consulta nueva. Devuelve `false` si ya había una con el mismo canal e ID externo
   * (otra entrega del mismo envío que llegó antes): no escribe nada.
   */
  insert(inquiry: Inquiry, actorId: string): Promise<boolean>;
  /** Guarda los cambios de una consulta existente. */
  save(inquiry: Inquiry, actorId: string): Promise<void>;
}

/** Las reglas de asignación automática de consultas (`inquiry_assignment_rules` y sus agentes). */
export interface InquiryRuleRepository {
  findById(id: InquiryRuleId): Promise<InquiryAssignmentRule | undefined>;
  /** Bloquea la regla hasta el fin de la transacción: dos consultas a la vez no toman el mismo turno. */
  findForUpdate(id: InquiryRuleId): Promise<InquiryAssignmentRule | undefined>;
  /** Todas, activas e inactivas: como mucho `MAX_INQUIRY_RULES`. */
  findAll(): Promise<InquiryAssignmentRule[]>;
  save(rule: InquiryAssignmentRule, actorId: string): Promise<void>;
  delete(id: InquiryRuleId): Promise<void>;
}

/** Las respuestas rápidas (`quick_replies`). */
export interface QuickReplyRepository {
  findById(id: QuickReplyId): Promise<QuickReply | undefined>;
  /** `actorId` queda como autor de la fila (`created_by` / `updated_by`). */
  save(reply: QuickReply, actorId: string): Promise<void>;
  delete(id: QuickReplyId): Promise<void>;
}

/** Las acciones masivas encoladas (`opportunity_bulk_operations`). */
export interface OpportunityBulkOperationRepository {
  findById(id: OpportunityBulkOperationId): Promise<OpportunityBulkOperation | undefined>;
  /** `actorId` queda como autor de la fila (`created_by` / `updated_by`). */
  save(operation: OpportunityBulkOperation, actorId: string): Promise<void>;
}

/** Catálogo de estados editables: como mucho `MAX_OPPORTUNITY_STAGES`. */
export interface OpportunityStageRepository {
  findById(id: OpportunityStageId): Promise<OpportunityStage | undefined>;
  /** Todos (activos e inactivos), por posición. */
  findAll(): Promise<OpportunityStage[]>;
  save(stage: OpportunityStage, actorId: string): Promise<void>;
}

/** Catálogo de motivos de cierre: como mucho `MAX_CLOSE_REASONS`. */
export interface OpportunityCloseReasonRepository {
  findById(id: OpportunityCloseReasonId): Promise<OpportunityCloseReason | undefined>;
  /** Todos (activos e inactivos), por posición. */
  findAll(): Promise<OpportunityCloseReason[]>;
  save(reason: OpportunityCloseReason, actorId: string): Promise<void>;
}

/** Las reglas automáticas de estado y el mapeador de estados de Tokko (fila única). */
export interface OpportunitySettingsRepository {
  get(): Promise<OpportunityRules>;
  save(rules: OpportunityRules, actorId: string, now: Date): Promise<void>;
  /** Como mucho `MAX_TOKKO_STATES`, en el orden en que se cargaron. */
  getTokkoStates(): Promise<TokkoStateMapping[]>;
  saveTokkoStates(states: readonly TokkoStateMapping[], actorId: string, now: Date): Promise<void>;
}

export interface ClientTagGroupRepository {
  findById(id: ClientTagGroupId): Promise<ClientTagGroup | undefined>;
  findByName(name: string): Promise<ClientTagGroup | undefined>;
  nextPosition(): Promise<number>;
  /** Cuántas etiquetas tiene el grupo: un grupo con etiquetas no se borra. */
  countTags(id: ClientTagGroupId): Promise<number>;
  save(group: ClientTagGroup, actorId: string): Promise<void>;
  delete(id: ClientTagGroupId): Promise<void>;
}

/** Un contacto que pasó de una etiqueta a otra al unificarlas. */
export interface MovedTagAssignment {
  readonly clientId: string;
  /** Todas sus etiquetas antes de la unificación. */
  readonly tagIdsBefore: readonly string[];
}

export interface ClientTagRepository {
  findById(id: ClientTagId): Promise<ClientTag | undefined>;
  /** Otra etiqueta con el mismo nombre en el mismo grupo (sin distinguir mayúsculas). */
  findInGroup(groupId: ClientTagGroupId | undefined, name: string): Promise<ClientTag | undefined>;
  /**
   * Una etiqueta con ese nombre en cualquier grupo (sin distinguir mayúsculas), para reusarla en
   * vez de crear otra: la suelta si la hay; si no, la de un grupo, la primera creada.
   */
  findByName(name: string): Promise<ClientTag | undefined>;
  /** Cuáles de estos IDs existen. */
  findExistingIds(ids: readonly string[]): Promise<readonly string[]>;
  /** Cuántos contactos la tienen (también los de la papelera): una etiqueta en uso no se borra. */
  countUses(id: ClientTagId): Promise<number>;
  /**
   * Pasa a `target` hasta `limit` contactos que tienen `source` (los que ya tenían las dos quedan
   * con una) y devuelve cuáles, con las etiquetas que tenían antes. Se llama hasta que devuelve
   * menos de `limit`: así no se trae toda la agenda. No borra `source`.
   */
  moveAssignments(
    source: ClientTagId,
    target: ClientTagId,
    limit: number,
    actorId: string,
    now: Date,
  ): Promise<readonly MovedTagAssignment[]>;
  save(tag: ClientTag, actorId: string): Promise<void>;
  delete(id: ClientTagId): Promise<void>;
}

/** El timeline de la ficha: solo inserción. */
export interface ClientActivityRepository {
  /** `actorId` queda como autor de la fila. */
  add(activity: ClientActivity, actorId: string): Promise<void>;
  /**
   * Inserta si no existe otra con el mismo ID y devuelve si la insertó: las reacciones a eventos
   * usan el ID del evento, así una reentrega no la duplica.
   */
  record(activity: ClientActivity): Promise<boolean>;
}

/** Los envíos de propiedades por link (#104). */
export interface SharedListingRepository {
  findById(id: SharedListingId): Promise<SharedListing | undefined>;
  /** Por el hash del token del link público. */
  findByTokenHash(tokenHash: string): Promise<SharedListing | undefined>;
  /** `actorId` queda como autor de la fila (`created_by` / `updated_by`). */
  save(listing: SharedListing, actorId: string): Promise<void>;
}

export interface FeaturedListingRepository {
  /** Las destacadas vigentes del cliente entre estas propiedades. */
  findActive(clientId: ClientId, propertyIds: readonly string[]): Promise<FeaturedListing[]>;
  /** Estas destacadas, vigentes o quitadas. */
  findByIds(ids: readonly FeaturedListingId[]): Promise<FeaturedListing[]>;
  /** Las vigentes del cliente con auto-envío de novedades, como mucho `limit`. */
  findAutoSending(clientId: ClientId, limit: number): Promise<FeaturedListing[]>;
  save(listing: FeaturedListing, actorId: string): Promise<void>;
}

/** Lo que el cruce con el stock encontró para mandarles a los clientes (#106). */
export interface FollowUpMatchRepository {
  /**
   * Guarda la coincidencia si es nueva. Devuelve `false` si el cliente ya la tenía: la misma
   * propiedad como nueva, o la misma baja (operación y precio).
   */
  add(match: FollowUpMatch, actorId: string): Promise<boolean>;
  /** Las que el cliente todavía no recibió, las más viejas primero, como mucho `limit`. */
  findPending(clientId: ClientId, limit: number): Promise<FollowUpMatch[]>;
  /** Salieron en este envío. */
  markSent(
    ids: readonly FollowUpMatchId[],
    sharedListingId: SharedListingId,
    now: Date,
    actorId: string,
  ): Promise<void>;
  /** Ya no corresponde mandarlas (el cliente se dio de baja, la propiedad dejó de verse, ...). */
  discard(ids: readonly FollowUpMatchId[], now: Date, actorId: string): Promise<void>;
}

/** Las búsquedas guardadas de los clientes, con su papelera. */
export interface SavedSearchRepository {
  /** Incluye las borradas. */
  findById(id: SavedSearchId): Promise<SavedSearch | undefined>;
  /** Las vigentes del cliente, las actualizadas último primero, como mucho `limit`. */
  findActiveByClient(clientId: ClientId, limit: number): Promise<SavedSearch[]>;
  countActiveByClient(clientId: ClientId): Promise<number>;
  /** `actorId` queda como autor de la fila (`created_by` / `updated_by`). */
  save(search: SavedSearch, actorId: string): Promise<void>;
  /**
   * Anota cuándo salió el último resumen con coincidencias de estas búsquedas (#208). No es una
   * edición: no cambia `updated_at` (el orden de la ficha) ni `updated_by`.
   */
  markDigestSent(ids: readonly SavedSearchId[], at: Date): Promise<void>;
}

export interface SearchSubscriptionRepository {
  findByTokenHash(tokenHash: string): Promise<SearchSubscription | undefined>;
  /** Cuántas pidió este email desde `since`, confirmadas o no (el tope anti abuso). */
  countRequestedSince(email: Email, since: Date): Promise<number>;
  /** `actorId` queda como autor de la fila (`created_by` / `updated_by`). */
  save(subscription: SearchSubscription, actorId: string): Promise<void>;
  /**
   * Borra las que vencieron sin confirmar antes de `before`, de a `limit`: guardan un nombre y un
   * email que nadie confirmó. Devuelve cuántas borró.
   */
  deleteExpired(before: Date, limit: number): Promise<number>;
}

export interface ClientImportRepository {
  findById(id: ClientImportId): Promise<ClientImport | undefined>;
  /** `actorId` queda como autor de la fila (`created_by` / `updated_by`). */
  save(job: ClientImport, actorId: string): Promise<void>;
  /** Una fila que no se importó. */
  addProblem(importId: ClientImportId, problem: ImportRowProblem, now: Date): Promise<void>;
}
