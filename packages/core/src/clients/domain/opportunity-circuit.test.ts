import { describe, expect, it } from 'vitest';

import { parseId } from '../../shared';

import { Opportunity, deadlineOf, type OpportunityId } from './opportunity';
import type { ClientId } from './client';
import { initialStage, NO_RULES } from './opportunity-settings';
import { OpportunityStage, resolveStageFor, type OpportunityStageId } from './opportunity-stage';
import { canTransition, isCircuitStatus, type OpportunityStatus } from './opportunity-status';

// El circuito de Norde (#272): estados nuevos, plazos, vencimientos y el mapeador.

function id<T extends string>(n: number) {
  const parsed = parseId<T>(`00000000-0000-7000-8000-${String(n).padStart(12, '0')}`);
  if (parsed.isErr()) throw new Error('Invalid test id');
  return parsed.value;
}

const T0 = new Date('2026-12-01T12:00:00Z');
const HOUR = 60 * 60 * 1000;
const at = (hours: number) => new Date(T0.getTime() + hours * HOUR);

let stageSequence = 100;
function aStage(
  category: OpportunityStatus,
  options: { readonly responseHours?: number; readonly position?: number } = {},
): OpportunityStage {
  stageSequence += 1;
  const created = OpportunityStage.create({
    id: id<'OpportunityStage'>(stageSequence),
    name: category,
    color: '#000000',
    category,
    responseHours: options.responseHours,
    existingCount: options.position ?? 0,
    now: T0,
  });
  if (created.isErr()) throw new Error('stage');
  return created.value;
}

function anOpportunity(
  stage: OpportunityStage,
  /** `null`: sin agente (un `undefined` tomaría el valor por defecto). */
  agentId: string | null = 'agent-1',
  now: Date = T0,
): Opportunity {
  const opportunity = Opportunity.open({
    id: id<'Opportunity'>(1) satisfies OpportunityId,
    clientId: id<'Client'>(2) satisfies ClientId,
    originChannel: 'zonaprop',
    type: 'sale',
    intent: 'contact',
    stage: stage.ref(),
    agent: { agentId: agentId ?? undefined, branchId: undefined },
    statusChangeId: id<'OpportunityStatusChange'>(3),
    now,
  });
  opportunity.pullEvents();
  return opportunity;
}

const change = (hours: number, n = 50) => ({
  id: id<'OpportunityStatusChange'>(n),
  now: at(hours),
});

describe('the circuit of Norde', () => {
  it('goes Pendiente contactar → Contactado → Interesado → Visita agendada, and back', () => {
    expect(canTransition('new', 'contacted')).toBe(true);
    expect(canTransition('contacted', 'interested')).toBe(true);
    expect(canTransition('interested', 'visiting')).toBe(true);
    expect(canTransition('visiting', 'interested')).toBe(true);
    expect(canTransition('interested', 'contacted')).toBe(true);
    expect(canTransition('interested', 'lost')).toBe(true);
    expect(canTransition('interested', 'new')).toBe(false);
  });

  it('keeps an active stage only in the categories of the circuit', () => {
    expect(
      ['new', 'contacted', 'interested', 'visiting', 'lost'].every((c) =>
        isCircuitStatus(c as OpportunityStatus),
      ),
    ).toBe(true);
    expect(isCircuitStatus('negotiating')).toBe(false);
    expect(isCircuitStatus('won')).toBe(false);
    expect(isCircuitStatus('referred_to_partner')).toBe(false);

    const won = aStage('won');
    expect(won.deactivate({ activeInCategory: 1, usedByRule: false }, T0).isOk()).toBe(true);
    const lost = aStage('lost');
    const kept = lost.deactivate({ activeInCategory: 1, usedByRule: false }, T0);
    expect(kept.isErr() && kept.error).toEqual({ type: 'LastActiveStage', category: 'lost' });
  });
});

describe('stage deadline', () => {
  it('keeps whole hours, up to a month, only in open stages', () => {
    expect(aStage('new', { responseHours: 24.7 }).responseHours).toBe(24);
    expect(aStage('new', { responseHours: 5000 }).responseHours).toBe(720);
    expect(aStage('new', { responseHours: 0 }).responseHours).toBeUndefined();
    expect(aStage('lost', { responseHours: 24 }).responseHours).toBeUndefined();
  });

  it('reports a deadline change as an update', () => {
    const stage = aStage('contacted');
    expect(stage.update({ name: 'contacted', color: '#000000', responseHours: 48 }, T0)).toBe(true);
    expect(stage.responseHours).toBe(48);
    expect(stage.update({ name: 'contacted', color: '#000000', responseHours: 48 }, T0)).toBe(
      false,
    );
  });
});

describe('retiring a stage', () => {
  it('deactivates it pointing to an active open replacement, once', () => {
    const negotiating = aStage('negotiating');
    const contacted = aStage('contacted');

    const retired = negotiating.retire(
      contacted.ref(),
      { activeInCategory: 1, usedByRule: false },
      T0,
    );
    expect(retired.isOk() && retired.value).toBe(true);
    expect(negotiating.isActive).toBe(false);
    expect(negotiating.replacedById).toBe(contacted.id);

    const again = negotiating.retire(
      contacted.ref(),
      { activeInCategory: 0, usedByRule: false },
      T0,
    );
    expect(again.isOk() && again.value).toBe(false);
  });

  it('rejects itself, an inactive or closed replacement, a rule stage and the last of the circuit', () => {
    const won = aStage('won');
    const lost = aStage('lost');
    const interested = aStage('interested');
    const context = { activeInCategory: 2, usedByRule: false };
    const error = (result: ReturnType<OpportunityStage['retire']>) =>
      result.isErr() ? result.error.type : undefined;

    expect(error(won.retire(won.ref(), context, T0))).toBe('InvalidReplacementStage');
    expect(error(won.retire(lost.ref(), context, T0))).toBe('InvalidReplacementStage');
    expect(error(won.retire({ ...interested.ref(), isActive: false }, context, T0))).toBe(
      'InvalidReplacementStage',
    );
    expect(error(won.retire(interested.ref(), { ...context, usedByRule: true }, T0))).toBe(
      'StageUsedByRule',
    );
    const visiting = aStage('visiting');
    expect(
      error(visiting.retire(interested.ref(), { activeInCategory: 1, usedByRule: false }, T0)),
    ).toBe('LastActiveStage');
  });

  it('forgets the replacement when it is reactivated', () => {
    const won = aStage('won');
    won.retire(aStage('interested').ref(), { activeInCategory: 1, usedByRule: false }, T0);
    expect(won.reactivate(T0)).toBe(true);
    expect(won.replacedById).toBeUndefined();
  });

  it('resolves a category without active stages to the replacement of its retired stage', () => {
    const won = aStage('won');
    const interested = aStage('interested');
    const pending = aStage('new');
    expect(resolveStageFor([won, interested, pending], 'won')?.id).toBe(won.id);

    won.retire(interested.ref(), { activeInCategory: 1, usedByRule: false }, T0);
    expect(resolveStageFor([won, interested, pending], 'won')?.id).toBe(interested.id);
    expect(resolveStageFor([pending], 'won')).toBeUndefined();
  });

  it('opens a new opportunity in the usual stage when "Aplica a otra" was retired', () => {
    const referred = aStage('referred_to_partner');
    const pending = aStage('new');
    expect(initialStage([referred, pending], NO_RULES, true)?.id).toBe(referred.id);

    referred.retire(aStage('interested').ref(), { activeInCategory: 1, usedByRule: false }, T0);
    expect(initialStage([referred, pending], NO_RULES, true)?.id).toBe(pending.id);
  });
});

describe('deadlines and overdue opportunities', () => {
  it('counts the deadline from the latest of the stage change and the assignment', () => {
    expect(deadlineOf({ statusChangedAt: at(0), assignedAt: at(5) }, 24)).toEqual(at(29));
    expect(deadlineOf({ statusChangedAt: at(10), assignedAt: at(5) }, 24)).toEqual(at(34));
    expect(deadlineOf({ statusChangedAt: at(0), assignedAt: undefined }, 24)).toBeUndefined();
    expect(deadlineOf({ statusChangedAt: at(0), assignedAt: at(0) }, undefined)).toBeUndefined();
  });

  it('marks it once when the deadline passed, announcing it to its agent', () => {
    const pending = aStage('new', { responseHours: 24 });
    const opportunity = anOpportunity(pending);

    expect(opportunity.markOverdue(24, at(23))).toBe(false);
    expect(opportunity.markOverdue(24, at(24))).toBe(true);
    expect(opportunity.overdueAt).toEqual(at(24));
    expect(opportunity.pullEvents()).toEqual([
      expect.objectContaining({
        type: 'clients.opportunity_overdue',
        payload: {
          opportunityId: opportunity.id,
          clientId: opportunity.clientId,
          agentId: 'agent-1',
          stageId: pending.id,
        },
      }),
    ]);
    expect(opportunity.markOverdue(24, at(30))).toBe(false);
  });

  it('does not mark one without agent, without deadline or closed', () => {
    const pending = aStage('new', { responseHours: 24 });
    expect(anOpportunity(pending, null).markOverdue(24, at(48))).toBe(false);
    expect(anOpportunity(pending).markOverdue(undefined, at(48))).toBe(false);

    const lost = aStage('lost');
    const closed = anOpportunity(pending);
    closed.close(
      { id: id<'OpportunityCloseReason'>(9), rating: 'negative', isActive: true },
      lost.ref(),
      change(1),
    );
    expect(closed.markOverdue(24, at(48))).toBe(false);
  });

  it('starts the deadline again when it changes stage or agent', () => {
    const pending = aStage('new', { responseHours: 24 });
    const contacted = aStage('contacted', { responseHours: 48 });
    const opportunity = anOpportunity(pending);
    opportunity.markOverdue(24, at(30));

    opportunity.moveToStage(contacted.ref(), change(31));
    expect(opportunity.overdueAt).toBeUndefined();
    expect(opportunity.markOverdue(48, at(78))).toBe(false);
    expect(opportunity.markOverdue(48, at(79))).toBe(true);

    opportunity.assignAgent({ agentId: 'agent-2', branchId: undefined }, at(80), { by: 'admin' });
    expect(opportunity.overdueAt).toBeUndefined();
    expect(opportunity.toSnapshot().assignedAt).toEqual(at(80));
    expect(opportunity.markOverdue(48, at(127))).toBe(false);
    expect(opportunity.markOverdue(48, at(128))).toBe(true);
  });

  it('keeps the deadline when only the branch changes, and drops it without agent', () => {
    const opportunity = anOpportunity(aStage('new', { responseHours: 24 }));
    opportunity.assignAgent({ agentId: 'agent-1', branchId: 'branch-2' }, at(10), { by: 'admin' });
    expect(opportunity.toSnapshot().assignedAt).toEqual(T0);

    opportunity.assignAgent({ agentId: undefined, branchId: undefined }, at(11), { by: 'admin' });
    expect(opportunity.toSnapshot().assignedAt).toBeUndefined();
  });
});

describe('remapping to the replacement of a retired stage', () => {
  it('moves without transitions and reopens a closed one, without reason', () => {
    const negotiating = aStage('negotiating');
    const won = aStage('won');
    const interested = aStage('interested');
    const opportunity = anOpportunity(negotiating);
    opportunity.close(
      { id: id<'OpportunityCloseReason'>(9), rating: 'positive', isActive: true },
      won.ref(),
      change(1),
    );

    const remapped = opportunity.remapToStage(interested.ref(), change(2, 51));
    expect(remapped.isOk() && remapped.value).toBe(true);
    expect(opportunity.toSnapshot()).toMatchObject({
      status: 'interested',
      stageId: interested.id,
      closedAt: undefined,
      closeReasonId: undefined,
      statusChangedAt: at(2),
    });
    expect(opportunity.isOpen()).toBe(true);
    expect(opportunity.pullEvents().at(-1)).toMatchObject({
      type: 'clients.opportunity_status_changed',
      payload: { from: 'won', to: 'interested' },
    });
  });

  it('rejects an inactive or closing stage, and does nothing in the same stage', () => {
    const interested = aStage('interested');
    const opportunity = anOpportunity(interested);
    const lost = aStage('lost');
    const remap = (stage: {
      id: OpportunityStageId;
      category: OpportunityStatus;
      isActive: boolean;
    }) => opportunity.remapToStage(stage, change(1));

    expect(remap(lost.ref()).isErr()).toBe(true);
    expect(remap({ ...aStage('contacted').ref(), isActive: false }).isErr()).toBe(true);
    const same = remap(interested.ref());
    expect(same.isOk() && same.value).toBe(false);
  });
});
