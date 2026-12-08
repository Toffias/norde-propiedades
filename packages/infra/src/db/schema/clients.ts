import { sql, type AnyColumn, type SQL } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import {
  authorship,
  linkAuthorship,
  notDeleted,
  searchText,
  singletonId,
  timestamps,
  trash,
  NIL_UUID,
} from './columns';
import { coreSchema } from './core-schema';

/**
 * Inicial del nombre para la agenda A–Z: minúscula y sin acentos (la "Á" va con la "a", la "ñ"
 * con la "n"). Lo que no es una letra de la "a" a la "z" (números, sin nombre) va en "#".
 */
export function clientInitial(name: SQL | AnyColumn): SQL {
  return sql`left(core.search_normalize(coalesce(${name}, '')), 1)`;
}

export const clients = coreSchema.table(
  'clients',
  {
    id: uuid('id').primaryKey(),
    name: text('name'),
    /** Teléfono principal. Junto con `email`, es la base de la deduplicación. */
    phoneE164: text('phone_e164'),
    /** `Phone.matchKey`: el mismo celular con o sin el 9 da la misma clave. */
    phoneMatchKey: text('phone_match_key'),
    /** Email principal. */
    email: text('email'),
    /** `person` / `company` / `group`. */
    kind: text('kind').notNull().default('person'),
    /** Tipos de cliente (propietario, comprador, inquilino…), validados en el dominio. */
    clientTypes: text('client_types')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Usuario del módulo identity: solo el ID, sin foreign key entre módulos. */
    agentId: uuid('agent_id'),
    /** Sucursal del módulo identity: solo el ID, sin foreign key entre módulos. */
    branchId: uuid('branch_id'),
    companyName: text('company_name'),
    jobTitle: text('job_title'),
    website: text('website'),
    birthDate: date('birth_date', { mode: 'string' }),
    address: text('address'),
    country: text('country'),
    language: text('language'),
    documentType: text('document_type'),
    documentNumber: text('document_number'),
    searchText: searchText('name', 'email', 'phone_e164', 'company_name', 'document_number'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    /** Nullable hasta el backfill (expand): la `0000` no la tenía. */
    createdBy: text('created_by'),
    updatedBy: text('updated_by'),
    ...trash(),
    /**
     * Se unificó con otro contacto: queda vacío en la papelera, apuntando al que lo absorbió (sin
     * foreign key: es el mismo módulo, pero el principal también puede unificarse después).
     */
    mergedIntoId: uuid('merged_into_id'),
  },
  (t) => [
    // La deduplicación también la garantiza la base (dos procesos pueden registrar a la vez).
    uniqueIndex('clients_phone_match_key_uq')
      .on(t.phoneMatchKey)
      .where(sql`phone_match_key is not null`),
    uniqueIndex('clients_email_uq')
      .on(t.email)
      .where(sql`email is not null`),
    index('clients_agent_updated_idx').on(t.agentId, t.updatedAt).where(notDeleted),
    index('clients_kind_name_idx').on(t.kind, t.name).where(notDeleted),
    // Índice alfabético de la grilla (conteo y página por letra).
    index('clients_name_lower_idx')
      .on(sql`lower(${t.name})`)
      .where(notDeleted),
    // Agenda A–Z: conteo por inicial (sin acentos) y página de cada letra por nombre.
    index('clients_initial_name_idx')
      .on(clientInitial(t.name), sql`lower(${t.name})`, t.id)
      .where(notDeleted),
    index('clients_created_idx').on(t.createdAt).where(notDeleted),
    index('clients_updated_idx').on(t.updatedAt).where(notDeleted),
    index('clients_branch_idx').on(t.branchId).where(notDeleted),
    index('clients_client_types_idx').using('gin', t.clientTypes),
    index('clients_search_text_idx').using('gin', t.searchText.op('gin_trgm_ops')),
    // Papelera: listado de borrados por fecha.
    index('clients_deleted_idx')
      .on(t.deletedAt)
      .where(sql`deleted_at is not null`),
    // Supresión: los duplicados unificados en un contacto se suprimen con él.
    index('clients_merged_into_idx')
      .on(t.mergedIntoId)
      .where(sql`merged_into_id is not null`),
  ],
);

export const clientChannels = coreSchema.table(
  'client_channels',
  {
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    channel: text('channel').notNull(),
    externalId: text('external_id').notNull(),
    firstContactAt: timestamp('first_contact_at', { withTimezone: true }).notNull(),
    lastContactAt: timestamp('last_contact_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.clientId, t.channel, t.externalId] }),
    index('client_channels_identity_idx').on(t.channel, t.externalId),
  ],
);

/**
 * Todos los teléfonos del cliente, en orden. El primero (el principal) se copia en
 * `clients.phone_e164`, que tiene el índice único de la deduplicación.
 */
export const clientPhones = coreSchema.table(
  'client_phones',
  {
    id: uuid('id').primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    /** `main` / `mobile` / `work` / `other`. */
    kind: text('kind').notNull(),
    phoneE164: text('phone_e164').notNull(),
    /** `Phone.matchKey`: deduplicación contra todos los teléfonos, no solo el principal. */
    phoneMatchKey: text('phone_match_key').notNull(),
    contactHours: text('contact_hours'),
    position: integer('position').notNull().default(0),
    ...timestamps(),
    ...authorship(),
  },
  (t) => [
    index('client_phones_client_idx').on(t.clientId, t.position),
    index('client_phones_match_key_idx').on(t.phoneMatchKey),
  ],
);

/** Todos los emails del cliente; el primero se copia en `clients.email`. */
export const clientEmails = coreSchema.table(
  'client_emails',
  {
    id: uuid('id').primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    /** `main` / `work` / `other`. */
    kind: text('kind').notNull(),
    email: text('email').notNull(),
    ...timestamps(),
    ...authorship(),
  },
  (t) => [
    index('client_emails_client_idx').on(t.clientId),
    index('client_emails_email_idx').on(sql`lower(${t.email})`),
  ],
);

/** Relaciones entre clientes: trabaja en, es miembro de, relacionado. */
export const clientRelations = coreSchema.table(
  'client_relations',
  {
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    relatedClientId: uuid('related_client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    /** `works_at` / `member_of` / `related`. */
    kind: text('kind').notNull(),
    label: text('label'),
    ...linkAuthorship(),
  },
  (t) => [
    primaryKey({ columns: [t.clientId, t.relatedClientId, t.kind] }),
    index('client_relations_related_idx').on(t.relatedClientId),
  ],
);

export const clientTagGroups = coreSchema.table(
  'client_tag_groups',
  {
    id: uuid('id').primaryKey(),
    name: text('name').notNull(),
    position: integer('position').notNull().default(0),
    ...timestamps(),
    ...authorship(),
  },
  (t) => [
    index('client_tag_groups_position_idx').on(t.position, t.id),
    index('client_tag_groups_name_idx').on(t.name, t.id),
    index('client_tag_groups_name_trgm_idx').using(
      'gin',
      sql`core.search_normalize(${t.name}) gin_trgm_ops`,
    ),
  ],
);

export const clientTags = coreSchema.table(
  'client_tags',
  {
    id: uuid('id').primaryKey(),
    groupId: uuid('group_id').references(() => clientTagGroups.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    color: text('color'),
    ...timestamps(),
    ...authorship(),
  },
  (t) => [
    uniqueIndex('client_tags_group_name_uq').on(
      sql`coalesce(${t.groupId}, ${NIL_UUID})`,
      sql`lower(${t.name})`,
    ),
    // Filtro por grupo y contador de etiquetas de cada grupo.
    index('client_tags_group_idx').on(t.groupId, t.name),
    index('client_tags_name_idx').on(t.name, t.id),
    index('client_tags_name_trgm_idx').using(
      'gin',
      sql`core.search_normalize(${t.name}) gin_trgm_ops`,
    ),
  ],
);

export const clientTagAssignments = coreSchema.table(
  'client_tag_assignments',
  {
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    tagId: uuid('tag_id')
      .notNull()
      .references(() => clientTags.id, { onDelete: 'restrict' }),
    ...linkAuthorship(),
  },
  (t) => [
    primaryKey({ columns: [t.clientId, t.tagId] }),
    // Filtro por etiqueta y contador de clientes por etiqueta.
    index('client_tag_assignments_tag_idx').on(t.tagId),
  ],
);

/** Estados de oportunidad editables, cada uno con una categoría fija del dominio (ADR 0013). */
export const opportunityStages = coreSchema.table(
  'opportunity_stages',
  {
    id: uuid('id').primaryKey(),
    name: text('name').notNull(),
    color: text('color').notNull(),
    position: integer('position').notNull().default(0),
    /** Un `OpportunityStatus` (`new`, `contacted`, …). Las reglas y los reportes usan esto. */
    category: text('category').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    /** Horas antes de avisarle al asesor (#272). Sin plazo, no se avisa. */
    responseHours: integer('response_hours'),
    /** El estado al que se pasaron sus oportunidades al retirarlo con el mapeador (#272). */
    replacedById: uuid('replaced_by_id'),
    ...timestamps(),
    ...authorship(),
  },
  (t) => [index('opportunity_stages_category_position_idx').on(t.category, t.position)],
);

export const opportunityCloseReasons = coreSchema.table(
  'opportunity_close_reasons',
  {
    id: uuid('id').primaryKey(),
    name: text('name').notNull(),
    /** `positive` / `negative` / `neutral`. */
    rating: text('rating').notNull(),
    position: integer('position').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    ...timestamps(),
    ...authorship(),
  },
  (t) => [index('opportunity_close_reasons_position_idx').on(t.position)],
);

export const opportunities = coreSchema.table(
  'opportunities',
  {
    id: uuid('id').primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    originChannel: text('origin_channel').notNull(),
    type: text('type').notNull(),
    intent: text('intent').notNull(),
    /** Categoría del estado (ADR 0013): se mantiene igual a la de `stage_id`. */
    status: text('status').notNull(),
    /** Nullable hasta el backfill de los estados editables. */
    stageId: uuid('stage_id').references(() => opportunityStages.id, { onDelete: 'restrict' }),
    /** Propiedad del módulo properties: solo el ID, sin foreign key entre módulos. */
    propertyId: uuid('property_id'),
    /** Emprendimiento del módulo properties: solo el ID, sin foreign key entre módulos. */
    developmentId: uuid('development_id'),
    /** Usuario del módulo identity: solo el ID, sin foreign key entre módulos. */
    agentId: uuid('agent_id'),
    /** Sucursal del módulo identity: solo el ID, sin foreign key entre módulos. */
    branchId: uuid('branch_id'),
    search: jsonb('search'),
    /** Se reemplaza por `client_activities` (columna a retirar en la migración contract). */
    notes: jsonb('notes')
      .notNull()
      .default(sql`'[]'::jsonb`),
    statusChangedAt: timestamp('status_changed_at', { withTimezone: true }),
    /** Cuándo la recibió su agente actual: con `status_changed_at` arma el plazo (#272). */
    assignedAt: timestamp('assigned_at', { withTimezone: true }),
    /** Cuándo pasó el plazo de su estado actual (#272); se limpia al moverla o reasignarla. */
    overdueAt: timestamp('overdue_at', { withTimezone: true }),
    lastActivityAt: timestamp('last_activity_at', { withTimezone: true }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closeReasonId: uuid('close_reason_id').references(() => opportunityCloseReasons.id, {
      onDelete: 'restrict',
    }),
    /** Inmobiliaria socia a la que se derivó (`referred_to_partner`). */
    partnerName: text('partner_name'),
    referredAt: timestamp('referred_at', { withTimezone: true }),
    referralResult: text('referral_result'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    /** Nullable hasta el backfill (expand): la `0000` no la tenía. */
    createdBy: text('created_by'),
    updatedBy: text('updated_by'),
  },
  (t) => [
    // El tablero ordena cada sección por "en esta etapa desde" (la misma expresión del listado).
    index('opportunities_stage_waiting_idx').on(
      t.stageId,
      sql`coalesce(${t.statusChangedAt}, ${t.createdAt})`,
      t.id,
    ),
    index('opportunities_close_reason_idx').on(t.closeReasonId),
    index('opportunities_client_status_idx').on(t.clientId, t.status),
    index('opportunities_status_created_idx').on(t.status, t.createdAt),
    index('opportunities_agent_status_updated_idx').on(t.agentId, t.status, t.updatedAt),
    index('opportunities_stage_status_changed_idx').on(t.stageId, t.statusChangedAt),
    index('opportunities_status_last_activity_idx').on(t.status, t.lastActivityAt),
    index('opportunities_property_idx').on(t.propertyId),
    index('opportunities_development_idx').on(t.developmentId),
    index('opportunities_branch_status_idx').on(t.branchId, t.status),
    index('opportunities_origin_channel_created_idx').on(t.originChannel, t.createdAt),
    // Oportunidades de la ficha del cliente, las más nuevas primero.
    index('opportunities_client_created_idx').on(t.clientId, t.createdAt.desc(), t.id.desc()),
    // Pipeline (#9): cada sección es un estado, ordenada por actualización o creación.
    index('opportunities_stage_updated_idx').on(t.stageId, t.updatedAt, t.id),
    index('opportunities_stage_created_idx').on(t.stageId, t.createdAt, t.id),
    // Contadores por estado con la visibilidad del actor y los filtros de agente, sucursal y canal.
    index('opportunities_agent_stage_idx').on(t.agentId, t.stageId),
    index('opportunities_branch_stage_idx').on(t.branchId, t.stageId),
    index('opportunities_origin_channel_stage_idx').on(t.originChannel, t.stageId),
    // Filtro por categoría.
    index('opportunities_status_updated_idx').on(t.status, t.updatedAt),
    // Las que pueden vencer (#272): con agente y sin marcar, por estado.
    index('opportunities_deadline_idx')
      .on(t.stageId, t.statusChangedAt)
      .where(sql`${t.agentId} is not null and ${t.overdueAt} is null`),
  ],
);

/** Historial de cambios de estado: vigencia y tiempo de conversión. */
export const opportunityStatusChanges = coreSchema.table(
  'opportunity_status_changes',
  {
    id: uuid('id').primaryKey(),
    opportunityId: uuid('opportunity_id')
      .notNull()
      .references(() => opportunities.id, { onDelete: 'cascade' }),
    fromStageId: uuid('from_stage_id'),
    toStageId: uuid('to_stage_id'),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    changedBy: text('changed_by').notNull(),
    changedAt: timestamp('changed_at', { withTimezone: true }).notNull(),
    /** El evento que disparó una regla automática: un cambio por evento (idempotencia). */
    sourceEventId: uuid('source_event_id'),
  },
  (t) => [
    index('opportunity_status_changes_opportunity_idx').on(t.opportunityId, t.changedAt),
    index('opportunity_status_changes_to_status_idx').on(t.toStatus, t.changedAt),
    uniqueIndex('opportunity_status_changes_source_event_uq')
      .on(t.sourceEventId)
      .where(sql`${t.sourceEventId} is not null`),
  ],
);

/**
 * Acciones masivas sobre oportunidades encoladas como job (más de 100): qué se pidió, quién, y
 * hasta dónde llegó (`cursor`, por ID) para retomar si el job se corta.
 */
export const opportunityBulkOperations = coreSchema.table(
  'opportunity_bulk_operations',
  {
    id: uuid('id').primaryKey(),
    /** `change_stage` / `close` / `reassign`, con su estado, motivo o agente. */
    action: jsonb('action').notNull(),
    /** El filtro del pipeline tal como llegó: se vuelve a validar al procesar. */
    selection: jsonb('selection').notNull(),
    /** `pending` / `running` / `done` / `failed`. */
    status: text('status').notNull(),
    totals: jsonb('totals').notNull(),
    cursor: uuid('cursor'),
    failure: text('failure'),
    requestedBy: text('requested_by').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    ...timestamps(),
    ...authorship(),
  },
  (t) => [
    index('opportunity_bulk_operations_requested_idx').on(t.requestedBy, t.createdAt),
    // Procesos en segundo plano (ADR 0040).
    index('opportunity_bulk_operations_active_requester_idx')
      .on(t.requestedBy)
      .where(sql`status in ('pending', 'running')`),
    index('opportunity_bulk_operations_requester_updated_idx').on(t.requestedBy, t.updatedAt),
    index('opportunity_bulk_operations_updated_idx').on(t.updatedAt),
  ],
);

/** Estado a aplicar en cada regla automática de oportunidades (fila única). */
export const opportunitySettings = coreSchema.table(
  'opportunity_settings',
  {
    ...singletonId(),
    stageOnCreateId: uuid('stage_on_create_id').references(() => opportunityStages.id),
    stageOnAssignId: uuid('stage_on_assign_id').references(() => opportunityStages.id),
    stageOnReactivateId: uuid('stage_on_reactivate_id').references(() => opportunityStages.id),
    stageForOwnersId: uuid('stage_for_owners_id').references(() => opportunityStages.id),
    stageAfterMessageId: uuid('stage_after_message_id').references(() => opportunityStages.id),
    stageAfterLikeId: uuid('stage_after_like_id').references(() => opportunityStages.id),
    stageAfterDislikeId: uuid('stage_after_dislike_id').references(() => opportunityStages.id),
    /** El mapeador de estados de Tokko (#272): `[{ name, stageId | null }]`. */
    tokkoStates: jsonb('tokko_states')
      .notNull()
      .default(sql`'[]'::jsonb`),
    ...timestamps(),
    ...authorship(),
  },
  () => [check('opportunity_settings_singleton', sql`id`)],
);

/** Actividad de la ficha del cliente: notas, cambios de estado, envíos, reacciones, consultas. */
export const clientActivities = coreSchema.table(
  'client_activities',
  {
    id: uuid('id').primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    opportunityId: uuid('opportunity_id').references(() => opportunities.id, {
      onDelete: 'cascade',
    }),
    /**
     * `note` / `status_change` / `listing_sent` / `listing_viewed` / `listing_reaction` /
     * `inquiry` / `message` / `merge`.
     */
    kind: text('kind').notNull(),
    /** Usuario o actor de sistema. */
    actorId: text('actor_id').notNull(),
    body: jsonb('body')
      .notNull()
      .default(sql`'{}'::jsonb`),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    ...timestamps(),
    ...authorship(),
  },
  (t) => [
    index('client_activities_client_occurred_idx').on(t.clientId, t.occurredAt.desc()),
    index('client_activities_opportunity_occurred_idx').on(t.opportunityId, t.occurredAt.desc()),
    // Timeline de la ficha filtrado por tipo ("solo notas").
    index('client_activities_client_kind_occurred_idx').on(
      t.clientId,
      t.kind,
      t.occurredAt.desc(),
      t.id.desc(),
    ),
    // Historial de una oportunidad filtrado por tipo (el modal del tablero).
    index('client_activities_opportunity_kind_occurred_idx').on(
      t.opportunityId,
      t.kind,
      t.occurredAt.desc(),
      t.id.desc(),
    ),
  ],
);

/** Consultas entrantes (portales, web, WhatsApp) antes y después de asignarse. */
export const inquiries = coreSchema.table(
  'inquiries',
  {
    id: uuid('id').primaryKey(),
    channel: text('channel').notNull(),
    /** ID de la consulta en el canal de origen (idempotencia). */
    externalId: text('external_id'),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull(),
    senderName: text('sender_name'),
    senderEmail: text('sender_email'),
    senderPhoneE164: text('sender_phone_e164'),
    senderPhoneMatchKey: text('sender_phone_match_key'),
    message: text('message'),
    /** Propiedad del módulo properties: solo el ID, sin foreign key entre módulos. */
    propertyId: uuid('property_id'),
    /** Emprendimiento del módulo properties: solo el ID, sin foreign key entre módulos. */
    developmentId: uuid('development_id'),
    /**
     * Sucursal del módulo identity que la atiende (la de la propiedad hasta que se asigna): solo el
     * ID, sin foreign key entre módulos.
     */
    branchId: uuid('branch_id'),
    /** `pending` / `assigned` / `deleted`. */
    status: text('status').notNull().default('pending'),
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'cascade' }),
    opportunityId: uuid('opportunity_id').references(() => opportunities.id, {
      onDelete: 'set null',
    }),
    /** Usuario del módulo identity: solo el ID, sin foreign key entre módulos. */
    assignedAgentId: uuid('assigned_agent_id'),
    assignedAt: timestamp('assigned_at', { withTimezone: true }),
    assignedBy: text('assigned_by'),
    autoTags: text('auto_tags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Payload original del canal, para reprocesar. */
    raw: jsonb('raw'),
    ...timestamps(),
    ...authorship(),
    ...trash(),
  },
  (t) => [
    uniqueIndex('inquiries_channel_external_uq')
      .on(t.channel, t.externalId)
      .where(sql`external_id is not null`),
    index('inquiries_status_received_idx').on(t.status, t.receivedAt).where(notDeleted),
    // Bandeja: filtro por sucursal dentro de una pestaña.
    index('inquiries_status_branch_received_idx')
      .on(t.status, t.branchId, t.receivedAt)
      .where(notDeleted),
    // Pestaña "Todas" (las no borradas), sola o por sucursal.
    index('inquiries_received_idx').on(t.receivedAt).where(notDeleted),
    index('inquiries_branch_received_idx').on(t.branchId, t.receivedAt).where(notDeleted),
    // Pestaña "Borradas".
    index('inquiries_deleted_received_idx')
      .on(t.receivedAt)
      .where(sql`deleted_at is not null`),
    index('inquiries_agent_received_idx').on(t.assignedAgentId, t.receivedAt).where(notDeleted),
    index('inquiries_channel_received_idx').on(t.channel, t.receivedAt).where(notDeleted),
    index('inquiries_sender_phone_idx').on(t.senderPhoneMatchKey),
    index('inquiries_sender_email_idx').on(sql`lower(${t.senderEmail})`),
    index('inquiries_client_idx').on(t.clientId),
    index('inquiries_property_idx').on(t.propertyId),
    index('inquiries_development_idx').on(t.developmentId),
  ],
);

/** Reglas de reparto de consultas. Las condiciones se evalúan en el dominio. */
export const inquiryAssignmentRules = coreSchema.table(
  'inquiry_assignment_rules',
  {
    id: uuid('id').primaryKey(),
    name: text('name').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    position: integer('position').notNull().default(0),
    conditions: jsonb('conditions')
      .notNull()
      .default(sql`'{}'::jsonb`),
    /** Estado del reparto ponderado (round robin con pesos). */
    cursor: bigint('cursor', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    ...timestamps(),
    ...authorship(),
  },
  (t) => [index('inquiry_assignment_rules_active_position_idx').on(t.isActive, t.position)],
);

export const inquiryAssignmentRuleAgents = coreSchema.table(
  'inquiry_assignment_rule_agents',
  {
    ruleId: uuid('rule_id')
      .notNull()
      .references(() => inquiryAssignmentRules.id, { onDelete: 'cascade' }),
    /** Usuario del módulo identity: solo el ID, sin foreign key entre módulos. */
    userId: uuid('user_id').notNull(),
    weight: integer('weight').notNull().default(1),
    /** Orden de los agentes en la regla: el reparto ponderado depende de él. */
    position: integer('position').notNull().default(0),
    ...linkAuthorship(),
  },
  (t) => [
    primaryKey({ columns: [t.ruleId, t.userId] }),
    index('inquiry_assignment_rule_agents_user_idx').on(t.userId),
  ],
);

/** Horario de atención y guardia para el reparto de consultas (fila única). */
export const inquirySettings = coreSchema.table(
  'inquiry_settings',
  {
    ...singletonId(),
    businessHours: jsonb('business_hours'),
    /** `assign` / `keep_pending` / `assign_to_on_call`. */
    offHoursPolicy: text('off_hours_policy').notNull().default('assign'),
    /** Usuario del módulo identity: solo el ID, sin foreign key entre módulos. */
    onCallUserId: uuid('on_call_user_id'),
    ...timestamps(),
    ...authorship(),
  },
  () => [check('inquiry_settings_singleton', sql`id`)],
);

/** Búsquedas guardadas de un cliente: lo que se cruza con el stock. */
export const savedSearches = coreSchema.table(
  'saved_searches',
  {
    id: uuid('id').primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    opportunityId: uuid('opportunity_id').references(() => opportunities.id, {
      onDelete: 'set null',
    }),
    name: text('name'),
    operation: text('operation').notNull(),
    propertyTypes: text('property_types')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    currency: text('currency'),
    minPriceCents: bigint('min_price_cents', { mode: 'bigint' }),
    maxPriceCents: bigint('max_price_cents', { mode: 'bigint' }),
    /** Ubicaciones del módulo properties: solo los IDs, sin foreign key entre módulos. */
    locationIds: uuid('location_ids')
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    minRooms: integer('min_rooms'),
    /** El resto de los filtros; no se filtra por SQL. */
    criteria: jsonb('criteria')
      .notNull()
      .default(sql`'{}'::jsonb`),
    autoSend: boolean('auto_send').notNull().default(false),
    /**
     * `daily` / `every_3_days` / `weekly` / `monthly` (#208). Las de antes de la `0060` quedaron
     * diarias, como funcionaban.
     */
    frequency: text('frequency').notNull().default('daily'),
    unsubscribedAt: timestamp('unsubscribed_at', { withTimezone: true }),
    lastMatchedAt: timestamp('last_matched_at', { withTimezone: true }),
    /** Último resumen que llevó coincidencias de la búsqueda: de acá cuenta la frecuencia. */
    lastDigestAt: timestamp('last_digest_at', { withTimezone: true }),
    ...timestamps(),
    ...authorship(),
    ...trash(),
  },
  (t) => [
    index('saved_searches_opportunity_idx').on(t.opportunityId),
    index('saved_searches_client_idx').on(t.clientId),
    // Búsquedas de la ficha del cliente, las actualizadas último primero.
    index('saved_searches_client_updated_idx')
      .on(t.clientId, t.updatedAt.desc(), t.id.desc())
      .where(notDeleted),
    // Papelera de búsquedas de la ficha del cliente, las borradas último primero.
    index('saved_searches_client_deleted_idx')
      .on(t.clientId, t.deletedAt.desc(), t.id.desc())
      .where(sql`deleted_at is not null`),
    // Prefiltro del cruce con el stock.
    index('saved_searches_matching_idx')
      .on(t.operation, t.currency)
      .where(sql`auto_send and deleted_at is null`),
    index('saved_searches_location_ids_idx').using('gin', t.locationIds),
    // Pantalla Búsquedas (Comercial): filtro por tipos de propiedad.
    index('saved_searches_property_types_idx').using('gin', t.propertyTypes),
    index('saved_searches_updated_idx').on(t.updatedAt).where(notDeleted),
    // Interesados de una propiedad (ficha, #6): por operación, los más recientes primero.
    index('saved_searches_operation_updated_idx')
      .on(t.operation, t.updatedAt, t.id)
      .where(sql`deleted_at is null and unsubscribed_at is null`),
  ],
);

/** Propiedades destacadas para un cliente, con su reacción. */
export const featuredListings = coreSchema.table(
  'featured_listings',
  {
    id: uuid('id').primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    opportunityId: uuid('opportunity_id').references(() => opportunities.id, {
      onDelete: 'set null',
    }),
    /** Propiedad del módulo properties: solo el ID, sin foreign key entre módulos. */
    propertyId: uuid('property_id').notNull(),
    /** Coincidencia con la búsqueda, de 0 a 100. */
    matchScore: smallint('match_score'),
    autoSendUpdates: boolean('auto_send_updates').notNull().default(false),
    /** `liked` / `disliked`. */
    reaction: text('reaction'),
    reactedAt: timestamp('reacted_at', { withTimezone: true }),
    featuredBy: text('featured_by').notNull(),
    featuredAt: timestamp('featured_at', { withTimezone: true }).notNull(),
    removedAt: timestamp('removed_at', { withTimezone: true }),
    ...timestamps(),
    ...authorship(),
  },
  (t) => [
    index('featured_listings_opportunity_idx').on(t.opportunityId),
    uniqueIndex('featured_listings_client_property_uq')
      .on(t.clientId, t.propertyId)
      .where(sql`removed_at is null`),
    index('featured_listings_property_idx').on(t.propertyId),
    index('featured_listings_client_featured_idx').on(t.clientId, t.featuredAt),
    // Destacadas vigentes de la ficha del cliente, las últimas primero.
    index('featured_listings_client_active_idx')
      .on(t.clientId, t.featuredAt.desc(), t.id.desc())
      .where(sql`removed_at is null`),
  ],
);

/** Envío de propiedades a un cliente por link (mail o WhatsApp). */
/**
 * Suscripciones a búsquedas pedidas desde la web, con confirmación por email (#208). Pendiente,
 * guarda el nombre y el email que dejó; al confirmar se borran (pasan al contacto) y queda atada a
 * él. Las que vencen sin confirmar las borra el job diario.
 */
export const searchSubscriptions = coreSchema.table(
  'search_subscriptions',
  {
    id: uuid('id').primaryKey(),
    /** Hash del token del link de confirmación. */
    tokenHash: text('token_hash').notNull(),
    name: text('name'),
    /** En minúsculas. */
    email: text('email'),
    summary: text('summary').notNull(),
    frequency: text('frequency').notNull(),
    operation: text('operation').notNull(),
    propertyTypes: text('property_types')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    currency: text('currency'),
    minPriceCents: bigint('min_price_cents', { mode: 'bigint' }),
    maxPriceCents: bigint('max_price_cents', { mode: 'bigint' }),
    /** Ubicaciones del módulo properties: solo los IDs, sin foreign key entre módulos. */
    locationIds: uuid('location_ids')
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    minRooms: integer('min_rooms'),
    requestedAt: timestamp('requested_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    /** La supresión del contacto se lleva sus suscripciones. */
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'cascade' }),
    savedSearchId: uuid('saved_search_id').references(() => savedSearches.id, {
      onDelete: 'set null',
    }),
    ...timestamps(),
    ...authorship(),
  },
  (t) => [
    uniqueIndex('search_subscriptions_token_hash_uq').on(t.tokenHash),
    // El tope de pedidos por email y por día.
    index('search_subscriptions_email_requested_idx').on(t.email, t.requestedAt),
    // La limpieza de las que vencieron sin confirmar.
    index('search_subscriptions_pending_expires_idx')
      .on(t.expiresAt)
      .where(sql`confirmed_at is null`),
    index('search_subscriptions_client_idx').on(t.clientId),
  ],
);

export const sharedListings = coreSchema.table(
  'shared_listings',
  {
    id: uuid('id').primaryKey(),
    /** Hash del token del link; el token en claro solo viaja en el link. */
    tokenHash: text('token_hash').notNull(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    /** La oportunidad abierta del cliente al enviarlo: la que mueven las reglas (#104). */
    opportunityId: uuid('opportunity_id').references(() => opportunities.id, {
      onDelete: 'set null',
    }),
    /** `email` / `whatsapp`. */
    channel: text('channel').notNull(),
    sentBy: text('sent_by').notNull(),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    ...timestamps(),
    ...authorship(),
  },
  (t) => [
    index('shared_listings_opportunity_idx').on(t.opportunityId),
    uniqueIndex('shared_listings_token_hash_uq').on(t.tokenHash),
    index('shared_listings_client_sent_idx').on(t.clientId, t.sentAt),
  ],
);

export const sharedListingItems = coreSchema.table(
  'shared_listing_items',
  {
    sharedListingId: uuid('shared_listing_id')
      .notNull()
      .references(() => sharedListings.id, { onDelete: 'cascade' }),
    /** Propiedad del módulo properties: solo el ID, sin foreign key entre módulos. */
    propertyId: uuid('property_id').notNull(),
    position: integer('position').notNull().default(0),
    firstOpenedAt: timestamp('first_opened_at', { withTimezone: true }),
    openCount: integer('open_count').notNull().default(0),
    /** `liked` / `disliked`. */
    reaction: text('reaction'),
    reactedAt: timestamp('reacted_at', { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    primaryKey({ columns: [t.sharedListingId, t.propertyId] }),
    index('shared_listing_items_property_idx').on(t.propertyId),
  ],
);

/**
 * Lo que el cruce con el stock encontró para mandarle a un cliente (#106): una propiedad nueva
 * para una búsqueda con envío automático o una baja de precio. Los índices únicos hacen el cruce
 * idempotente: la misma propiedad entra una sola vez como nueva y cada baja una vez por precio.
 */
export const followUpMatches = coreSchema.table(
  'follow_up_matches',
  {
    id: uuid('id').primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    /** Propiedad del módulo properties: solo el ID, sin foreign key entre módulos. */
    propertyId: uuid('property_id').notNull(),
    /** `new_listing` / `price_drop`. */
    reason: text('reason').notNull(),
    /** La búsqueda que coincidió, o la destacada a la que le bajó el precio. */
    savedSearchId: uuid('saved_search_id').references(() => savedSearches.id, {
      onDelete: 'set null',
    }),
    featuredListingId: uuid('featured_listing_id').references(() => featuredListings.id, {
      onDelete: 'set null',
    }),
    /** El precio de la operación que coincidió, al detectarla. */
    operation: text('operation').notNull(),
    currency: text('currency').notNull(),
    priceCents: bigint('price_cents', { mode: 'bigint' }),
    detectedAt: timestamp('detected_at', { withTimezone: true }).notNull(),
    /** Cuándo se le mandó en el resumen diario, y en qué envío. */
    sentAt: timestamp('sent_at', { withTimezone: true }),
    sharedListingId: uuid('shared_listing_id').references(() => sharedListings.id, {
      onDelete: 'set null',
    }),
    /** Cuándo dejó de corresponder mandarla (baja, envío apagado, propiedad que ya no se ve). */
    discardedAt: timestamp('discarded_at', { withTimezone: true }),
    ...timestamps(),
    ...authorship(),
  },
  (t) => [
    index('follow_up_matches_saved_search_idx').on(t.savedSearchId),
    index('follow_up_matches_featured_listing_idx').on(t.featuredListingId),
    index('follow_up_matches_shared_listing_idx').on(t.sharedListingId),
    uniqueIndex('follow_up_matches_new_listing_uq')
      .on(t.clientId, t.propertyId)
      .where(sql`reason = 'new_listing'`),
    uniqueIndex('follow_up_matches_price_drop_uq')
      .on(t.clientId, t.propertyId, t.operation, t.priceCents)
      .where(sql`reason = 'price_drop'`),
    // Las pendientes de mandar, por cliente.
    index('follow_up_matches_pending_idx')
      .on(t.clientId, t.detectedAt)
      .where(sql`sent_at is null and discarded_at is null`),
  ],
);

/** Respuestas rápidas (plantillas de mensaje). */
export const quickReplies = coreSchema.table(
  'quick_replies',
  {
    id: uuid('id').primaryKey(),
    name: text('name').notNull(),
    subject: text('subject'),
    body: text('body').notNull(),
    automation: jsonb('automation'),
    isActive: boolean('is_active').notNull().default(true),
    position: integer('position').notNull().default(0),
    ...timestamps(),
    ...authorship(),
  },
  (t) => [
    index('quick_replies_active_position_idx').on(t.isActive, t.position),
    // Listado por nombre de las activas o las inactivas, y búsqueda por nombre (#105).
    index('quick_replies_active_name_idx').on(t.isActive, t.name, t.id),
    index('quick_replies_name_trgm_idx').using(
      'gin',
      sql`core.search_normalize(${t.name}) gin_trgm_ops`,
    ),
  ],
);

/** Seguimiento automático: coincidencias nuevas y cambios en destacadas (fila única). */
export const followUpSettings = coreSchema.table(
  'follow_up_settings',
  {
    ...singletonId(),
    newMatchesEnabled: boolean('new_matches_enabled').notNull().default(false),
    newMatchesSubject: text('new_matches_subject'),
    newMatchesBody: text('new_matches_body'),
    featuredChangesEnabled: boolean('featured_changes_enabled').notNull().default(false),
    featuredChangesSubject: text('featured_changes_subject'),
    featuredChangesBody: text('featured_changes_body'),
    createSearchFromWebInquiry: boolean('create_search_from_web_inquiry').notNull().default(false),
    ...timestamps(),
    ...authorship(),
  },
  () => [check('follow_up_settings_singleton', sql`id`)],
);
