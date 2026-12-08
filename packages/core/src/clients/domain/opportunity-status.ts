import { err, ok, type Result } from '../../shared/domain/result';

/**
 * El circuito de Norde (#272): Pendiente contactar (`new`) → Contactado → Interesado → Visita
 * agendada (`visiting`), o No interesado (`lost`, se cierra con un motivo). Negociando, Ganada y
 * Aplica a otra inmobiliaria quedan en el dominio, pero Norde no los usa: sus estados se retiran
 * con el mapeador de Mi empresa.
 */
export const OPPORTUNITY_STATUSES = [
  'new',
  'contacted',
  /** "Interesado": hay potencial de venta (#272). */
  'interested',
  'visiting',
  'negotiating',
  'won',
  'lost',
  /** "Aplica a otra inmobiliaria": Norde no tiene hoy qué ofrecerle; se revisan inmobiliarias socias. */
  'referred_to_partner',
] as const;

export type OpportunityStatus = (typeof OPPORTUNITY_STATUSES)[number];

const TRANSITIONS: Readonly<Record<OpportunityStatus, readonly OpportunityStatus[]>> = {
  new: ['contacted', 'interested', 'visiting', 'referred_to_partner', 'lost'],
  contacted: ['interested', 'visiting', 'negotiating', 'referred_to_partner', 'lost'],
  interested: ['contacted', 'visiting', 'negotiating', 'won', 'lost'],
  visiting: ['contacted', 'interested', 'negotiating', 'won', 'lost'],
  negotiating: ['interested', 'visiting', 'won', 'lost'],
  // Si entra stock que coincide con su búsqueda, vuelve a "nuevo".
  referred_to_partner: ['new', 'contacted', 'interested', 'lost'],
  won: [],
  lost: [],
};

export interface InvalidStatusTransitionError {
  readonly type: 'InvalidStatusTransition';
  readonly from: OpportunityStatus;
  readonly to: OpportunityStatus;
}

export function canTransition(from: OpportunityStatus, to: OpportunityStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function checkTransition(
  from: OpportunityStatus,
  to: OpportunityStatus,
): Result<void, InvalidStatusTransitionError> {
  return canTransition(from, to)
    ? ok(undefined)
    : err({ type: 'InvalidStatusTransition', from, to });
}

/** Ganada y perdida cierran la oportunidad; el resto sigue abierta. */
export function isOpenStatus(status: OpportunityStatus): boolean {
  return status !== 'won' && status !== 'lost';
}

/**
 * Las categorías del circuito (#272): cada una conserva al menos un estado activo, porque las
 * oportunidades nacen, avanzan o se cierran ahí. Las demás pueden quedar sin estados activos.
 */
export const CIRCUIT_STATUSES: readonly OpportunityStatus[] = [
  'new',
  'contacted',
  'interested',
  'visiting',
  'lost',
];

export function isCircuitStatus(status: OpportunityStatus): boolean {
  return CIRCUIT_STATUSES.includes(status);
}
