import { describe, expect, it } from 'vitest';

import { parseId } from '../../shared';

import { Opportunity } from './opportunity';
import { OpportunityStage } from './opportunity-stage';
import {
  checkTokkoStates,
  MAX_TOKKO_STATES,
  tokkoCloseReason,
  tokkoOpportunityState,
  tokkoOpportunityType,
  tokkoOrigin,
} from './tokko-opportunity';

function id<T extends string>(n: number) {
  const parsed = parseId<T>(`00000000-0000-7000-8000-${String(n).padStart(12, '0')}`);
  if (parsed.isErr()) throw new Error('Invalid test id');
  return parsed.value;
}

describe('tokkoOpportunityState', () => {
  const pending = id<'OpportunityStage'>(11);
  const contacted = id<'OpportunityStage'>(12);
  const states = [
    { name: 'Pendiente contactar', stageId: pending },
    { name: 'Tomar acción', stageId: contacted },
    { name: 'Cerrado', stageId: undefined },
  ];

  it('translates with the mapper, ignoring accents, case and spaces; without a stage it closes', () => {
    expect(tokkoOpportunityState(states, 'Pendiente contactar')).toEqual({
      closed: false,
      stageId: pending,
    });
    expect(tokkoOpportunityState(states, 'Tomar Accion')).toEqual({
      closed: false,
      stageId: contacted,
    });
    expect(tokkoOpportunityState(states, ' CERRADO ')).toEqual({ closed: true });
  });

  it('does not know a state that is not in the mapper', () => {
    expect(tokkoOpportunityState(states, 'Archivado')).toBeUndefined();
    expect(tokkoOpportunityState([], 'Cerrado')).toBeUndefined();
  });
});

describe('checkTokkoStates', () => {
  const T0 = new Date('2026-01-01T00:00:00Z');
  const stage = (index: number, category: 'new' | 'won', isActive = true) => {
    const created = OpportunityStage.create({
      id: id<'OpportunityStage'>(index),
      name: `Estado ${index}`,
      color: '#000000',
      category,
      existingCount: 0,
      now: T0,
    });
    if (created.isErr()) throw new Error('stage');
    const value = created.value;
    if (!isActive) value.deactivate({ activeInCategory: 2, usedByRule: false }, T0);
    return value;
  };
  const open = stage(21, 'new');
  const inactive = stage(22, 'new', false);
  const closed = stage(23, 'won');
  const stages = [open, inactive, closed];
  const reason = (states: Parameters<typeof checkTokkoStates>[0]) => {
    const result = checkTokkoStates(states, stages);
    return result.isErr() ? result.error.reason : undefined;
  };

  it('cleans the names and accepts an open active stage or none (closed)', () => {
    const result = checkTokkoStates(
      [
        { name: '  Tomar   acción ', stageId: open.id },
        { name: 'Cerrado', stageId: undefined },
      ],
      stages,
    );
    expect(result.isOk() && result.value).toEqual([
      { name: 'Tomar acción', stageId: open.id },
      { name: 'Cerrado', stageId: undefined },
    ]);
  });

  it('rejects empty or repeated names, inactive or closed stages, and too many states', () => {
    expect(reason([{ name: '  ', stageId: undefined }])).toBe('empty_name');
    expect(
      reason([
        { name: 'Tomar acción', stageId: open.id },
        { name: 'TOMAR ACCION', stageId: undefined },
      ]),
    ).toBe('duplicate_name');
    expect(reason([{ name: 'Viejo', stageId: inactive.id }])).toBe('invalid_stage');
    expect(reason([{ name: 'Ganada', stageId: closed.id }])).toBe('invalid_stage');
    expect(
      reason(
        Array.from({ length: MAX_TOKKO_STATES + 1 }, (_, i) => ({
          name: `Estado ${i}`,
          stageId: undefined,
        })),
      ),
    ).toBe('too_many');
  });
});

describe('tokkoCloseReason', () => {
  it('translates the Tokko reasons to the ones of Norde, with the note in parentheses', () => {
    expect(tokkoCloseReason('Alquilo con nosotros ()')).toEqual({
      target: { name: 'Compró o alquiló con Norde', rating: 'positive' },
      note: undefined,
      type: 'rent',
    });
    expect(tokkoCloseReason('Compro con otro (se fue con la competencia)')).toEqual({
      target: { name: 'Compró o alquiló con otra inmobiliaria', rating: 'negative' },
      note: 'se fue con la competencia',
      type: 'sale',
    });
    expect(tokkoCloseReason('Fantasma ()').target.name).toBe('No respondió');
    expect(tokkoCloseReason('Sin seguimiento (-)').target.name).toBe('Dejó de buscar');
    expect(tokkoCloseReason('Es Propietario - Tasación exitosa ()')).toMatchObject({
      target: { name: 'Tasación exitosa', rating: 'positive' },
      type: 'appraisal',
    });
  });

  it('closes the rest as "Otro", keeping an unknown reason and dropping filler notes', () => {
    const other = { name: 'Otro', rating: 'negative' };
    expect(tokkoCloseReason('other (.\n)')).toEqual({
      target: other,
      note: undefined,
      type: undefined,
    });
    expect(tokkoCloseReason('()')).toMatchObject({ target: other, note: undefined });
    expect(tokkoCloseReason('-')).toMatchObject({ target: other, note: undefined });
    expect(tokkoCloseReason(undefined)).toMatchObject({ target: other, note: undefined });
    expect(tokkoCloseReason('Otro (ñ)')).toMatchObject({ target: other, note: undefined });
    expect(tokkoCloseReason('Vendió el auto (quiere esperar )')).toEqual({
      target: other,
      note: 'Motivo en Tokko: Vendió el auto. quiere esperar',
      type: undefined,
    });
  });
});

describe('tokkoOrigin', () => {
  it('takes the first origin, with one channel per portal', () => {
    expect(tokkoOrigin('ZonaProp | mercadolibre')).toBe('zonaprop');
    expect(tokkoOrigin('mercadolibre')).toBe('mercadolibre');
    expect(tokkoOrigin('icasas | enbuenosaires')).toBe('icasas');
    expect(tokkoOrigin('Reporte Inmobiliario')).toBe('reporte_inmobiliario');
    expect(tokkoOrigin('OLX')).toBe('olx');
    expect(tokkoOrigin('Sitio Web | properati')).toBe('web_form');
  });

  it('is the office without an origin or with an unknown one', () => {
    expect(tokkoOrigin(undefined)).toBe('office');
    expect(tokkoOrigin('')).toBe('office');
    expect(tokkoOrigin('Cartel en la vidriera')).toBe('office');
  });
});

describe('tokkoOpportunityType', () => {
  it('uses the reason first, then the tags, and is a sale by default', () => {
    expect(tokkoOpportunityType(tokkoCloseReason('Alquilo con otro ()'), ['Venta'])).toBe('rent');
    expect(tokkoOpportunityType(undefined, ['Web', 'Tasacion'])).toBe('appraisal');
    expect(tokkoOpportunityType(undefined, ['Alquiler', 'PH'])).toBe('rent');
    expect(tokkoOpportunityType(tokkoCloseReason('Fantasma ()'), ['Alquiler', 'Venta'])).toBe(
      'sale',
    );
    expect(tokkoOpportunityType(undefined, [])).toBe('sale');
  });
});

describe('Opportunity.imported', () => {
  const created = new Date('2024-02-01T03:00:00Z');
  const closed = new Date('2024-03-10T03:00:00Z');
  const base = {
    id: id<'Opportunity'>(1),
    clientId: id<'Client'>(2),
    originChannel: 'zonaprop' as const,
    type: 'sale' as const,
    agent: { agentId: 'a1', branchId: 'b1' },
    statusChangeId: id<'OpportunityStatusChange'>(3),
    note: 'Quedó en avisar',
    createdAt: created,
    statusChangedAt: closed,
    importedAt: new Date('2026-10-20T12:00:00Z'),
  };
  const lost = { id: id<'OpportunityStage'>(4), category: 'lost' as const, isActive: true };
  const negative = {
    id: id<'OpportunityCloseReason'>(5),
    rating: 'negative' as const,
    isActive: true,
  };

  it('arrives closed with its reason and the dates of the other system, announcing the import', () => {
    const result = Opportunity.imported({ ...base, stage: lost, closeReason: negative });
    if (result.isErr()) throw new Error(result.error.reason);
    const opportunity = result.value;

    expect(opportunity.toSnapshot()).toMatchObject({
      status: 'lost',
      stageId: lost.id,
      closeReasonId: negative.id,
      intent: 'contact',
      createdAt: created,
      statusChangedAt: closed,
      closedAt: closed,
      notes: [{ text: 'Quedó en avisar', createdAt: created }],
    });
    expect(opportunity.pullStatusChanges()).toEqual([
      expect.objectContaining({ fromStatus: undefined, toStatus: 'lost', changedAt: closed }),
    ]);
    // No es una consulta nueva: no dispara los avisos ni las reglas de "oportunidad creada".
    expect(opportunity.pullEvents().map((e) => e.type)).toEqual(['clients.opportunity_imported']);
  });

  it('arrives open without a reason, and never changes state before it was created', () => {
    const contacted = {
      id: id<'OpportunityStage'>(6),
      category: 'contacted' as const,
      isActive: true,
    };
    const result = Opportunity.imported({
      ...base,
      stage: contacted,
      closeReason: undefined,
      statusChangedAt: new Date('2020-01-01T00:00:00Z'),
    });

    expect(result.isOk() && result.value.toSnapshot()).toMatchObject({
      status: 'contacted',
      closedAt: undefined,
      statusChangedAt: created,
    });
  });

  it('rejects a closed one without a reason, an open one with a reason, or a mismatched one', () => {
    const reason = (r: ReturnType<typeof Opportunity.imported>) => r.isErr() && r.error.reason;
    const open = { id: id<'OpportunityStage'>(7), category: 'new' as const, isActive: true };
    const positive = { ...negative, rating: 'positive' as const };

    expect(reason(Opportunity.imported({ ...base, stage: lost, closeReason: undefined }))).toBe(
      'missing_close_reason',
    );
    expect(reason(Opportunity.imported({ ...base, stage: open, closeReason: negative }))).toBe(
      'unexpected_close_reason',
    );
    expect(reason(Opportunity.imported({ ...base, stage: lost, closeReason: positive }))).toBe(
      'close_stage_mismatch',
    );
  });
});
