// Contracts de las reservas de una propiedad (#13).

import { z } from 'zod';

import {
  idempotencyKeySchema,
  multiValueSchema,
  pageQuerySchema,
  sortSchema,
} from '../../shared/contracts';

import { AmountSchema } from './amount';
import { PercentageSchema, type PanelUserRef } from './detail';
import type { MoneyDto } from './index';
import {
  CURRENCIES,
  OPERATIONS,
  PROPERTY_TYPES,
  type Currency,
  type Operation,
  type PropertyType,
} from './values';

/** Replica `RESERVATION_STATUSES` del dominio. */
export const RESERVATION_STATUS_VALUES = ['active', 'fallen', 'signed'] as const;
export type ReservationStatusValue = (typeof RESERVATION_STATUS_VALUES)[number];

export const MAX_RESERVATION_NOTES_LENGTH = 2000;
export const MAX_FALLEN_REASON_LENGTH = 500;

/**
 * Lo que se carga y se edita de una reserva. El valor y la comisión en monto van con su moneda; la
 * comisión puede ser porcentaje, monto o ambos (los dos opcionales).
 */
const reservationTerms = {
  /** Sin agente: queda quien reserva. */
  agentUserId: z.uuid().optional(),
  managerUserId: z.uuid().optional(),
  /** En unidades; vacío: sin valor cargado. */
  amount: AmountSchema.optional(),
  currency: z.enum(CURRENCIES).optional(),
  commissionPct: PercentageSchema.optional(),
  commissionAmount: AmountSchema.optional(),
  commissionCurrency: z.enum(CURRENCIES).optional(),
  /** Fecha estimada de firma (`AAAA-MM-DD`). */
  estimatedSigningDate: z.iso.date('Ingresá una fecha válida.').optional(),
  notes: z.string().trim().max(MAX_RESERVATION_NOTES_LENGTH).optional(),
};

interface TermsWithCurrencies {
  readonly amount?: bigint | undefined;
  readonly currency?: Currency | undefined;
  readonly commissionAmount?: bigint | undefined;
  readonly commissionCurrency?: Currency | undefined;
}

/** Un monto sin moneda no se puede guardar. */
function withCurrencies<T extends z.ZodType<TermsWithCurrencies>>(schema: T) {
  return schema
    .refine((terms) => terms.amount === undefined || terms.currency !== undefined, {
      message: 'Elegí la moneda del valor.',
      path: ['currency'],
    })
    .refine(
      (terms) => terms.commissionAmount === undefined || terms.commissionCurrency !== undefined,
      { message: 'Elegí la moneda de la comisión.', path: ['commissionCurrency'] },
    );
}

export const ReservePropertyInputSchema = withCurrencies(
  z.object({
    propertyId: z.uuid(),
    /** Opcional: se puede reservar sin saber quién reservó y cargar el contacto después. */
    clientId: z.uuid('Elegí un contacto.').optional(),
    /** Si se reserva desde una destacada: la oportunidad a la que está atada. */
    opportunityId: z.uuid().optional(),
    operation: z.enum(OPERATIONS),
    ...reservationTerms,
    /** Clave de idempotencia del formulario (ADR 0050). */
    idempotencyKey: idempotencyKeySchema.optional(),
  }),
).refine((input) => input.opportunityId === undefined || input.clientId !== undefined, {
  message: 'Elegí el contacto de la oportunidad.',
  path: ['clientId'],
});
export type ReservePropertyInput = z.input<typeof ReservePropertyInputSchema>;

export const UpdateReservationInputSchema = withCurrencies(
  z.object({
    reservationId: z.uuid(),
    /**
     * El contacto que reservó: se carga (si se reservó sin él) o se cambia. Sin valor, queda el que
     * tenía. Si la reserva está atada a una oportunidad, el contacto no cambia.
     */
    clientId: z.uuid('Elegí un contacto.').optional(),
    ...reservationTerms,
  }),
);
export type UpdateReservationInput = z.input<typeof UpdateReservationInputSchema>;

export const FallReservationInputSchema = z.object({
  reservationId: z.uuid(),
  reason: z.string().trim().max(MAX_FALLEN_REASON_LENGTH).optional(),
});
export type FallReservationInput = z.input<typeof FallReservationInputSchema>;

export const SignReservationInputSchema = z.object({ reservationId: z.uuid() });
export type SignReservationInput = z.input<typeof SignReservationInputSchema>;

export const PROPERTY_RESERVATION_SORT_FIELDS = ['reservedAt', 'estimatedSigningDate'] as const;
export type PropertyReservationSortField = (typeof PROPERTY_RESERVATION_SORT_FIELDS)[number];

/** Las reservas de una propiedad (pestaña Reservas de la ficha): activas, caídas y firmadas. */
export const ListPropertyReservationsQuerySchema = pageQuerySchema({
  sortable: PROPERTY_RESERVATION_SORT_FIELDS,
  defaultSort: { field: 'reservedAt', direction: 'desc' },
}).extend({ propertyId: z.uuid() });
export type ListPropertyReservationsQuery = z.input<typeof ListPropertyReservationsQuerySchema>;

export const ActiveReservationQuerySchema = z.object({ propertyId: z.uuid() });
export type ActiveReservationQuery = z.input<typeof ActiveReservationQuerySchema>;

/** Una reserva, para la ficha de la propiedad. Los nombres se resuelven al leer. */
export interface ReservationRow {
  readonly id: string;
  readonly propertyId: string;
  /**
   * `undefined` si se reservó sin contacto. `name` es `undefined` si el contacto ya no está
   * (papelera o supresión).
   */
  readonly client: { readonly id: string; readonly name: string | undefined } | undefined;
  readonly opportunityId: string | undefined;
  readonly agent: PanelUserRef | undefined;
  readonly manager: PanelUserRef | undefined;
  readonly operation: Operation;
  readonly amount: MoneyDto | undefined;
  readonly commissionPct: number | undefined;
  readonly commission: MoneyDto | undefined;
  readonly status: ReservationStatusValue;
  readonly reservedAt: Date;
  readonly estimatedSigningDate: string | undefined;
  readonly fallenAt: Date | undefined;
  readonly fallenReason: string | undefined;
  readonly signedAt: Date | undefined;
  readonly notes: string | undefined;
}

// ---------- Listado de reservas (/reservas) ----------

export const RESERVATION_SORT_FIELDS = ['reservedAt', 'estimatedSigningDate'] as const;
export type ReservationSortField = (typeof RESERVATION_SORT_FIELDS)[number];

/** Tope de filas de una exportación a Excel. */
export const MAX_RESERVATION_EXPORT_ROWS = 10_000;

const ReservationFilterFields = {
  // Los de varios valores: alcanza con que coincida uno.
  status: multiValueSchema(z.enum(RESERVATION_STATUS_VALUES)),
  operation: multiValueSchema(z.enum(OPERATIONS)),
  /** El tipo de la propiedad reservada. */
  propertyType: multiValueSchema(z.enum(PROPERTY_TYPES)),
  agentId: z.uuid().optional(),
  managerId: z.uuid().optional(),
  branchId: z.uuid().optional(),
  /** Fechas `AAAA-MM-DD` de Buenos Aires, inclusive. */
  reservedFrom: z.iso.date().optional(),
  reservedTo: z.iso.date().optional(),
  signingFrom: z.iso.date().optional(),
  signingTo: z.iso.date().optional(),
};

function checkDateRanges(
  query: {
    readonly reservedFrom?: string | undefined;
    readonly reservedTo?: string | undefined;
    readonly signingFrom?: string | undefined;
    readonly signingTo?: string | undefined;
  },
  ctx: z.RefinementCtx,
): void {
  // Las fechas ISO se comparan bien como texto.
  for (const [from, to] of [
    ['reservedFrom', 'reservedTo'],
    ['signingFrom', 'signingTo'],
  ] as const) {
    const start = query[from];
    const end = query[to];
    if (start !== undefined && end !== undefined && start > end) {
      ctx.addIssue({
        code: 'custom',
        message: 'La fecha "desde" es posterior a "hasta".',
        path: [to],
      });
    }
  }
}

/** El orden del listado de reservas, el mismo en la grilla y en el Excel. */
const DEFAULT_RESERVATION_SORT = { field: 'reservedAt', direction: 'desc' } as const;

/** Todas las reservas, con filtros, paginadas en la base. */
export const ListReservationsQuerySchema = pageQuerySchema({
  sortable: RESERVATION_SORT_FIELDS,
  defaultSort: DEFAULT_RESERVATION_SORT,
})
  .extend(ReservationFilterFields)
  .superRefine(checkDateRanges);
export type ListReservationsQuery = z.input<typeof ListReservationsQuerySchema>;

/** Los filtros sin página ni orden (exportación de "todas las que cumplen"). */
export const ReservationFilterSchema = z
  .object(ReservationFilterFields)
  .superRefine(checkDateRanges);
export type ReservationFilter = z.input<typeof ReservationFilterSchema>;

/** Exporta lo que muestra el listado: sus filtros y su orden. */
export const ExportReservationsInputSchema = z.object({
  filter: ReservationFilterSchema.default({}),
  sort: sortSchema(RESERVATION_SORT_FIELDS, DEFAULT_RESERVATION_SORT),
});
export type ExportReservationsInput = z.input<typeof ExportReservationsInputSchema>;

/** Una reserva del listado: la de la ficha más la propiedad reservada. */
export interface ReservationListRow extends ReservationRow {
  readonly property: {
    readonly id: string;
    readonly code: string;
    readonly propertyType: PropertyType;
    /** La dirección para publicar, o el título si no tiene. */
    readonly address: string;
  };
}
