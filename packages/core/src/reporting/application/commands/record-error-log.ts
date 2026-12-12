import {
  err,
  ok,
  type Actor,
  type Clock,
  type ForbiddenError,
  type IdGenerator,
  type Result,
} from '../../../shared';
import { RecordErrorLogInputSchema, type RecordErrorLogInput } from '../../contracts';
import { redactErrorLog } from '../../domain/error-log';
import { invalidInput, type InvalidInputError } from '../home-support';
import type { ErrorLogRepository } from '../ports/error-log';

export type RecordErrorLogError = ForbiddenError | InvalidInputError;

/**
 * Guarda un error que logueó una app (ADR 0061), enmascarado y recortado. Es un registro técnico,
 * no un dato de negocio: no pasa por el outbox ni se audita.
 */
export class RecordErrorLog {
  constructor(
    private readonly deps: {
      readonly errors: ErrorLogRepository;
      readonly ids: IdGenerator;
      readonly clock: Clock;
    },
  ) {}

  async execute(
    input: RecordErrorLogInput,
    actor: Actor,
  ): Promise<Result<void, RecordErrorLogError>> {
    if (!actor.can('system-health:record')) return err({ type: 'Forbidden' });
    const parsed = RecordErrorLogInputSchema.safeParse(input);
    if (!parsed.success) return err(invalidInput(parsed.error));
    const { app, level, ...details } = parsed.data;
    await this.deps.errors.append({
      id: this.deps.ids.next(),
      occurredAt: this.deps.clock.now(),
      app,
      level,
      ...redactErrorLog(details),
    });
    return ok(undefined);
  }
}
