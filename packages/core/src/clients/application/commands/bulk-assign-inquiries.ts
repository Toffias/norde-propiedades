import {
  err,
  ok,
  type Actor,
  type Clock,
  type ForbiddenError,
  type IdGenerator,
  type Result,
} from '../../../shared';
import {
  BulkAssignInquiriesInputSchema,
  type BulkAssignInquiriesInput,
  type BulkAssignInquiriesOutput,
  type BulkAssignSkipReasonValue,
} from '../../contracts';
import { findExistingClient } from '../../domain/duplicate-check';
import {
  invalidInput,
  resolveAgent,
  type AgentNotFoundError,
  type InvalidInputError,
} from '../client-support';
import { assignInquiryIn, senderKeys, type AgentRef } from '../inquiry-assignment';
import { canManageInquiries, findInquiryForUpdate } from '../inquiry-support';
import type { ClientAgents } from '../ports/client-agents';
import type { ClientsUnitOfWork } from '../ports/clients-transaction';

export type BulkAssignInquiriesError = ForbiddenError | InvalidInputError | AgentNotFoundError;

type Outcome =
  | { readonly kind: 'assigned'; readonly clientCreated: boolean }
  | { readonly kind: 'skipped'; readonly reason: BulkAssignSkipReasonValue };

/**
 * Asignar juntas las consultas marcadas en la bandeja (`inquiries:manage`), como mucho una página.
 * Cada una va al contacto que comparte su teléfono o su email (el mismo que propone "Asignar" de a
 * una: primero por teléfono, y uno activo antes que uno en la papelera) o, si no hay, a uno nuevo
 * con sus datos. El agente y el tipo elegidos valen para todas, con la misma regla que
 * `AssignInquiry`.
 *
 * Cada consulta se asigna en su propia transacción: las que no se pueden (borradas, ya asignadas)
 * se saltean y se informan, sin deshacer las demás.
 */
export class BulkAssignInquiries {
  constructor(
    private readonly deps: {
      readonly uow: ClientsUnitOfWork;
      readonly agents: ClientAgents;
      readonly ids: IdGenerator;
      readonly clock: Clock;
    },
  ) {}

  async execute(
    input: BulkAssignInquiriesInput,
    actor: Actor,
  ): Promise<Result<BulkAssignInquiriesOutput, BulkAssignInquiriesError>> {
    if (!canManageInquiries(actor)) return err({ type: 'Forbidden' });

    const parsed = BulkAssignInquiriesInputSchema.safeParse(input);
    if (!parsed.success) return err(invalidInput(parsed.error));
    const data = parsed.data;

    let chosen: AgentRef | undefined;
    if (data.agentId !== undefined) {
      const resolved = await resolveAgent(this.deps.agents, data.agentId);
      if (resolved.isErr()) return err(resolved.error);
      chosen = resolved.value;
    }
    const fallback = chosen ?? (await this.actorAsAgent(actor));
    const now = this.deps.clock.now();

    let assigned = 0;
    let clientsCreated = 0;
    const skipped: { inquiryId: string; reason: BulkAssignSkipReasonValue }[] = [];
    for (const inquiryId of new Set(data.inquiryIds)) {
      const outcome = await this.deps.uow.run(async (tx): Promise<Outcome> => {
        const inquiry = await findInquiryForUpdate(tx.inquiries, inquiryId);
        if (!inquiry) return { kind: 'skipped', reason: 'not_found' };
        if (inquiry.isDeleted) return { kind: 'skipped', reason: 'in_trash' };
        if (inquiry.status === 'assigned') return { kind: 'skipped', reason: 'already_assigned' };

        const keys = senderKeys(inquiry);
        const existing = findExistingClient(await tx.clients.findMatching(keys), keys);
        const output = await assignInquiryIn(
          tx,
          actor,
          { ids: this.deps.ids, now },
          {
            inquiry,
            existing,
            type: data.type ?? inquiry.suggestedOpportunityType,
            // Sin elegir: el que ya tiene la oportunidad o, si nadie la tiene, quien asigna.
            chooseAgent: (current) =>
              Promise.resolve(chosen ?? (current.agentId === undefined ? fallback : current)),
          },
        );
        return { kind: 'assigned', clientCreated: output.clientCreated };
      });
      if (outcome.kind === 'skipped') {
        skipped.push({ inquiryId, reason: outcome.reason });
        continue;
      }
      assigned += 1;
      if (outcome.clientCreated) clientsCreated += 1;
    }

    return ok({ assigned, clientsCreated, skipped });
  }

  /** Quien asigna, si es un agente activo; si no, la oportunidad sigue sin nadie a cargo. */
  private async actorAsAgent(actor: Actor): Promise<AgentRef> {
    const nobody = { agentId: undefined, branchId: undefined };
    if (actor.kind !== 'user') return nobody;
    const resolved = await resolveAgent(this.deps.agents, actor.id);
    return resolved.isOk() ? resolved.value : nobody;
  }
}
