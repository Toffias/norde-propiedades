import { z } from 'zod';

import {
  MAX_PAGE_SIZE,
  multiValueSchema,
  pageQuerySchema,
} from '../../shared/contracts/pagination';

import type { ClientListingSummary } from './clients-activity';
import type { ClientUserRef } from './clients-panel';
import { CONTACT_CHANNEL_VALUES, type ContactChannelValue } from './contact-channels';
import { OPPORTUNITY_TYPE_VALUES, type OpportunityTypeValue } from './opportunity-values';

// ---------- Ingesta ----------

/** Largo máximo del mensaje de una consulta: lo que exceda lo corta el canal. */
export const MAX_INQUIRY_MESSAGE_LENGTH = 5000;

export const ReceiveInquiryInputSchema = z.object({
  channel: z.enum(CONTACT_CHANNEL_VALUES),
  /** ID de la consulta en el canal (el del portal, o el que genera la web por envío). */
  externalId: z.string().trim().min(1).max(200),
  /** Cuándo la recibió el canal; sin fecha, ahora. */
  receivedAt: z.coerce.date().optional(),
  name: z.string().trim().min(1).max(120).optional(),
  phone: z.string().trim().min(1).max(40).optional(),
  email: z.string().trim().min(1).max(254).optional(),
  message: z.string().trim().min(1).max(MAX_INQUIRY_MESSAGE_LENGTH).optional(),
  propertyId: z.uuid().optional(),
  developmentId: z.uuid().optional(),
});
export type ReceiveInquiryInput = z.input<typeof ReceiveInquiryInputSchema>;

/** Tope de IDs por consulta: una página de contactos de un portal. */
export const MAX_RECEIVED_LOOKUP = 100;

export const FindReceivedInquiriesInputSchema = z.object({
  channel: z.enum(CONTACT_CHANNEL_VALUES),
  externalIds: z.array(z.string().trim().min(1).max(200)).max(MAX_RECEIVED_LOOKUP),
});
export type FindReceivedInquiriesInput = z.input<typeof FindReceivedInquiriesInputSchema>;

export interface ReceiveInquiryOutput {
  readonly inquiryId: string;
  /** Ya había entrado (mismo canal e ID externo): no se creó otra. */
  readonly duplicate: boolean;
}

export const InquiryIdInputSchema = z.object({ inquiryId: z.uuid() });
export type InquiryIdInput = z.input<typeof InquiryIdInputSchema>;

// ---------- Bandeja ----------

/** Replica `INQUIRY_STATUSES` del dominio. */
export const INQUIRY_STATUS_VALUES = ['pending', 'assigned', 'deleted'] as const;
export type InquiryStatusValue = (typeof INQUIRY_STATUS_VALUES)[number];

/** Las pestañas de la bandeja: cada estado, más `all` (las no borradas), que es la de entrada. */
export const INQUIRY_TAB_VALUES = ['all', ...INQUIRY_STATUS_VALUES] as const;
export type InquiryTabValue = (typeof INQUIRY_TAB_VALUES)[number];

/** Replica `INQUIRY_TAG_KINDS` del dominio. */
export const INQUIRY_TAG_KIND_VALUES = ['channel', 'operation', 'type', 'neighborhood'] as const;
export type InquiryTagKindValue = (typeof INQUIRY_TAG_KIND_VALUES)[number];

export const INQUIRY_SORT_FIELDS = ['receivedAt'] as const;

/** Filtros de la bandeja, comunes a la lista y a los totales por pestaña. */
const inquiryFilterFields = {
  branchId: z.uuid().optional(),
  /** Alcanza con que coincida uno. */
  channel: multiValueSchema(z.enum(CONTACT_CHANNEL_VALUES)),
  propertyId: z.uuid().optional(),
  /** Fechas `AAAA-MM-DD` de Buenos Aires, inclusive. */
  receivedFrom: z.iso.date().optional(),
  receivedTo: z.iso.date().optional(),
};

function receivedRangeIsOrdered(query: {
  readonly receivedFrom?: string | undefined;
  readonly receivedTo?: string | undefined;
}): boolean {
  return (
    query.receivedFrom === undefined ||
    query.receivedTo === undefined ||
    // Las fechas ISO se comparan bien como texto.
    query.receivedFrom <= query.receivedTo
  );
}

const RECEIVED_RANGE_ERROR = {
  message: 'La fecha "desde" es posterior a "hasta".',
  path: ['receivedTo'],
};

export const ListInquiriesQuerySchema = pageQuerySchema({
  sortable: INQUIRY_SORT_FIELDS,
  defaultSort: { field: 'receivedAt', direction: 'desc' },
})
  .extend({ tab: z.enum(INQUIRY_TAB_VALUES).default('all'), ...inquiryFilterFields })
  .refine(receivedRangeIsOrdered, RECEIVED_RANGE_ERROR);
export type ListInquiriesQuery = z.input<typeof ListInquiriesQuerySchema>;

/** Los totales de las pestañas con los filtros de la bandeja (sin la pestaña). */
export const CountInquiriesByTabQuerySchema = z
  .object(inquiryFilterFields)
  .refine(receivedRangeIsOrdered, RECEIVED_RANGE_ERROR);
export type CountInquiriesByTabQuery = z.input<typeof CountInquiriesByTabQuerySchema>;

export type InquiryTabCounts = Readonly<Record<InquiryTabValue, number>>;

/** Replica `INQUIRY_SOURCES` del dominio: los indicadores de origen de la bandeja. */
export const INQUIRY_SOURCE_VALUES = [
  'mercadolibre',
  'zonaprop',
  'web_chat',
  'whatsapp',
  'other',
] as const;
export type InquirySourceValue = (typeof INQUIRY_SOURCE_VALUES)[number];

/** Las consultas recibidas en el mes en curso (sin las borradas), por origen. */
export interface InquirySourceCounts {
  /** `AAAA-MM` de Buenos Aires. */
  readonly month: string;
  readonly counts: Readonly<Record<InquirySourceValue, number>>;
}

export interface InquiryTag {
  readonly kind: InquiryTagKindValue;
  readonly value: string;
}

export interface InquiryBranchRef {
  readonly id: string;
  /** `undefined` si la sucursal ya no existe. */
  readonly name: string | undefined;
}

/** Una tarjeta de la bandeja. */
export interface InquiryInboxRow {
  readonly id: string;
  readonly channel: ContactChannelValue;
  readonly status: InquiryStatusValue;
  readonly receivedAt: Date;
  readonly senderName: string | undefined;
  readonly senderEmail: string | undefined;
  /** E.164. */
  readonly senderPhone: string | undefined;
  readonly message: string | undefined;
  readonly tags: readonly InquiryTag[];
  readonly propertyId: string | undefined;
  /** `undefined` si no consultó por una propiedad o ya no está en la cartera. */
  readonly property: ClientListingSummary | undefined;
  readonly branch: InquiryBranchRef | undefined;
  readonly clientId: string | undefined;
  readonly assignedAgent: ClientUserRef | undefined;
  readonly assignedAt: Date | undefined;
  /** Qué tipo de oportunidad se propone al asignarla (por las operaciones de la propiedad). */
  readonly suggestedType: OpportunityTypeValue;
  /** Solo en "Borradas". */
  readonly deletedAt: Date | undefined;
  /** `undefined` si la borró un proceso del sistema. */
  readonly deletedBy: ClientUserRef | undefined;
}

// ---------- Asignación ----------

export const AssignInquiryInputSchema = z.object({
  inquiryId: z.uuid(),
  /**
   * A uno de los clientes que coinciden por teléfono o email, o a uno nuevo (solo si no coincide
   * ninguno: no se crean dos clientes con los mismos datos).
   */
  target: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('client'), clientId: z.uuid() }),
    z.object({ kind: z.literal('new') }),
  ]),
  /**
   * El agente a cargo de la oportunidad. Sin elegir, el que ya tiene (el del cliente) o, si el
   * cliente es nuevo, quien asigna.
   */
  agentId: z.uuid().optional(),
  /** Sin elegir, el que se propone por la propiedad consultada. */
  type: z.enum(OPPORTUNITY_TYPE_VALUES).optional(),
});
export type AssignInquiryInput = z.input<typeof AssignInquiryInputSchema>;

export interface AssignInquiryOutput {
  readonly clientId: string;
  readonly opportunityId: string;
  readonly clientCreated: boolean;
  readonly opportunityCreated: boolean;
}

/** Las marcadas de una página de la bandeja, como mucho. */
export const MAX_BULK_ASSIGN_INQUIRIES = MAX_PAGE_SIZE;

export const BulkAssignInquiriesInputSchema = z.object({
  inquiryIds: z
    .array(z.uuid())
    .min(1, { error: 'Elegí al menos una consulta.' })
    .max(MAX_BULK_ASSIGN_INQUIRIES, {
      error: `Podés asignar hasta ${String(MAX_BULK_ASSIGN_INQUIRIES)} consultas juntas.`,
    }),
  /** Como en `AssignInquiry`: sin elegir, el del contacto o, si es nuevo, quien asigna. */
  agentId: z.uuid().optional(),
  /** Sin elegir, el que se propone para cada una por su propiedad. */
  type: z.enum(OPPORTUNITY_TYPE_VALUES).optional(),
});
export type BulkAssignInquiriesInput = z.input<typeof BulkAssignInquiriesInputSchema>;

/** Por qué una consulta marcada no se asignó. */
export const BULK_ASSIGN_SKIP_REASON_VALUES = [
  'not_found',
  'in_trash',
  'already_assigned',
] as const;
export type BulkAssignSkipReasonValue = (typeof BULK_ASSIGN_SKIP_REASON_VALUES)[number];

export const BULK_ASSIGN_SKIP_REASON_LABELS: Readonly<Record<BulkAssignSkipReasonValue, string>> = {
  not_found: 'Ya no está',
  in_trash: 'Está en Borradas',
  already_assigned: 'Ya estaba asignada',
};

export interface BulkAssignInquiriesOutput {
  readonly assigned: number;
  /** De las asignadas, cuántas crearon un contacto nuevo. */
  readonly clientsCreated: number;
  readonly skipped: readonly {
    readonly inquiryId: string;
    readonly reason: BulkAssignSkipReasonValue;
  }[];
}

/** Las coincidencias van por relevancia (teléfono primero, activos primero): no se ordenan. */
export const INQUIRY_MATCH_SORT_FIELDS = ['relevance'] as const;

export const ListInquiryMatchesQuerySchema = pageQuerySchema({
  sortable: INQUIRY_MATCH_SORT_FIELDS,
  defaultSort: { field: 'relevance', direction: 'desc' },
}).extend({ inquiryId: z.uuid() });
export type ListInquiryMatchesQuery = z.input<typeof ListInquiryMatchesQuerySchema>;

/** Un cliente que comparte el teléfono o el email de la consulta. */
export interface InquiryClientMatch {
  readonly id: string;
  /** El nombre o, si es una empresa sin nombre de contacto, la razón social. */
  readonly name: string | undefined;
  readonly agent: ClientUserRef | undefined;
  readonly matchedByPhone: boolean;
  readonly matchedByEmail: boolean;
  readonly createdAt: Date;
  /** La última vez que se comunicó por algún canal. */
  readonly lastContactAt: Date | undefined;
  /** Está en la papelera: asignarle la consulta lo restaura. */
  readonly deleted: boolean;
  /** Si el actor puede abrir su ficha. */
  readonly viewable: boolean;
}
