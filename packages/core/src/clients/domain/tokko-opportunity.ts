import { err, ok, type Result } from '../../shared/domain/result';

import type { ContactChannel } from './contact-channel';
import { normalizeName } from './duplicate-check';
import type { OpportunityType } from './opportunity';
import type { CloseReasonRating } from './opportunity-close-reason';
import type { OpportunityStage, OpportunityStageId } from './opportunity-stage';
import { isOpenStatus } from './opportunity-status';

// Cómo se traduce la oportunidad que trae la exportación de contactos de Tokko (en Tokko el
// contacto es la oportunidad). Decidido con Norde el 2026-10-20 (`docs/negocio/decisiones.md`);
// el estado sale del mapeador de Mi empresa (#272).

/**
 * Una equivalencia del mapeador de estados (#272): el estado como lo exporta Tokko y el estado de
 * Norde al que pasa. Sin estado de Norde, la oportunidad llega cerrada, con el motivo de Tokko.
 */
export interface TokkoStateMapping {
  readonly name: string;
  readonly stageId: OpportunityStageId | undefined;
}

/** Cuántos estados de Tokko puede tener el mapeador. */
export const MAX_TOKKO_STATES = 30;

const MAX_TOKKO_STATE_NAME_LENGTH = 60;

/** El estado de Tokko: abierto en un estado de Norde, o cerrado (con un motivo). */
export type TokkoOpportunityState =
  { readonly closed: false; readonly stageId: OpportunityStageId } | { readonly closed: true };

/** `undefined` si el mapeador no tiene ese estado de Tokko. */
export function tokkoOpportunityState(
  states: readonly TokkoStateMapping[],
  raw: string,
): TokkoOpportunityState | undefined {
  const key = normalizeName(raw);
  const mapping = states.find((state) => normalizeName(state.name) === key);
  if (mapping === undefined) return undefined;
  return mapping.stageId === undefined
    ? { closed: true }
    : { closed: false, stageId: mapping.stageId };
}

export interface InvalidTokkoStatesError {
  readonly type: 'InvalidTokkoStates';
  readonly reason: 'too_many' | 'empty_name' | 'duplicate_name' | 'invalid_stage';
}

/**
 * Valida el mapeador: hasta `MAX_TOKKO_STATES`, nombres únicos (sin tildes ni mayúsculas) y cada
 * uno a un estado activo y abierto, o cerrado. Devuelve los nombres limpios.
 */
export function checkTokkoStates(
  states: readonly TokkoStateMapping[],
  stages: readonly OpportunityStage[],
): Result<TokkoStateMapping[], InvalidTokkoStatesError> {
  const invalid = (reason: InvalidTokkoStatesError['reason']) =>
    err({ type: 'InvalidTokkoStates' as const, reason });
  if (states.length > MAX_TOKKO_STATES) return invalid('too_many');
  const seen = new Set<string>();
  const cleaned: TokkoStateMapping[] = [];
  for (const state of states) {
    const name = state.name.trim().replace(/\s+/g, ' ').slice(0, MAX_TOKKO_STATE_NAME_LENGTH);
    const key = normalizeName(name);
    if (key === '') return invalid('empty_name');
    if (seen.has(key)) return invalid('duplicate_name');
    seen.add(key);
    if (state.stageId !== undefined) {
      const stage = stages.find((s) => s.id === state.stageId);
      if (!stage?.isActive || !isOpenStatus(stage.category)) return invalid('invalid_stage');
    }
    cleaned.push({ name, stageId: state.stageId });
  }
  return ok(cleaned);
}

/** Un motivo de cierre de Norde: se busca por nombre y, si no está, se crea con esa calificación. */
export interface CloseReasonTarget {
  readonly name: string;
  readonly rating: CloseReasonRating;
}

const WITH_NORDE: CloseReasonTarget = { name: 'Compró o alquiló con Norde', rating: 'positive' };
const WITH_OTHER: CloseReasonTarget = {
  name: 'Compró o alquiló con otra inmobiliaria',
  rating: 'negative',
};
const NO_ANSWER: CloseReasonTarget = { name: 'No respondió', rating: 'negative' };
const STOPPED: CloseReasonTarget = { name: 'Dejó de buscar', rating: 'negative' };
const APPRAISAL: CloseReasonTarget = { name: 'Tasación exitosa', rating: 'positive' };
const OTHER: CloseReasonTarget = { name: 'Otro', rating: 'negative' };

const REASONS: Readonly<Record<string, CloseReasonTarget>> = {
  'alquilo con nosotros': WITH_NORDE,
  'compro con nosotros': WITH_NORDE,
  'alquilo con otro': WITH_OTHER,
  'compro con otro': WITH_OTHER,
  fantasma: NO_ANSWER,
  'sin seguimiento': STOPPED,
  'es propietario - tasacion exitosa': APPRAISAL,
  other: OTHER,
  otro: OTHER,
};

export interface TokkoCloseReason {
  readonly target: CloseReasonTarget;
  /** La nota entre paréntesis y, si el motivo no se conocía, cuál era. */
  readonly note: string | undefined;
  /** Qué operación sugiere el motivo ("Alquiló con…" es un alquiler). */
  readonly type: OpportunityType | undefined;
}

/** Una nota con menos de 3 letras o números ("-", ".", "ñ") es relleno. */
const MIN_NOTE_CHARACTERS = 3;

function meaningful(note: string): string | undefined {
  const text = note.trim().replace(/\s+/g, ' ');
  return (text.match(/[\p{L}\p{N}]/gu) ?? []).length >= MIN_NOTE_CHARACTERS ? text : undefined;
}

/** "Motivo (nota)", como lo exporta Tokko. Vacío o "-": "Otro". */
export function tokkoCloseReason(raw: string | undefined): TokkoCloseReason {
  const match = /^(.*?)\s*\(([\s\S]*)\)\s*$/.exec(raw ?? '');
  const name = (match ? match[1] : raw)?.trim() ?? '';
  const note = match?.[2] === undefined ? undefined : meaningful(match[2]);
  const key = normalizeName(name);
  const known = REASONS[key];
  const target = known ?? OTHER;
  const unknownName = known === undefined && meaningful(name) !== undefined ? name : undefined;
  const notes = [unknownName && `Motivo en Tokko: ${unknownName}`, note].filter(
    (part): part is string => Boolean(part),
  );
  const type: OpportunityType | undefined = key.startsWith('alquilo')
    ? 'rent'
    : key.startsWith('compro')
      ? 'sale'
      : target === APPRAISAL
        ? 'appraisal'
        : undefined;
  return { target, note: notes.length > 0 ? notes.join('. ') : undefined, type };
}

const ORIGINS: Readonly<Record<string, ContactChannel>> = {
  zonaprop: 'zonaprop',
  mercadolibre: 'mercadolibre',
  argenprop: 'argenprop',
  'sitio web': 'web_form',
  icasas: 'icasas',
  properati: 'properati',
  olx: 'olx',
  liderprop: 'liderprop',
  enbuenosaires: 'enbuenosaires',
  'reporte inmobiliario': 'reporte_inmobiliario',
};

/** El primero de los orígenes ("ZonaProp | mercadolibre"). Sin origen o desconocido: oficina. */
export function tokkoOrigin(raw: string | undefined): ContactChannel {
  const first = (raw ?? '').split('|')[0] ?? '';
  return ORIGINS[normalizeName(first)] ?? 'office';
}

/**
 * Tokko no exporta la operación: sale del motivo y, si no, de las etiquetas ("Tasacion",
 * "Alquiler" sin "Venta"). El resto es venta.
 */
export function tokkoOpportunityType(
  reason: TokkoCloseReason | undefined,
  tagNames: readonly string[],
): OpportunityType {
  if (reason?.type !== undefined) return reason.type;
  const tags = new Set(tagNames.map((tag) => normalizeName(tag)));
  if (tags.has('tasacion')) return 'appraisal';
  if (tags.has('alquiler') && !tags.has('venta')) return 'rent';
  return 'sale';
}
