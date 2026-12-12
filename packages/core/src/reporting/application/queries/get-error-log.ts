import { err, ok, type Actor, type ForbiddenError, type Result } from '../../../shared';
import {
  GetErrorLogQuerySchema,
  type ErrorLogDetail,
  type GetErrorLogQuery,
} from '../../contracts';
import { invalidInput, type InvalidInputError } from '../home-support';
import type { ErrorLogQuery } from '../ports/error-log';

import { toErrorLogDetail } from './list-error-logs';

export type GetErrorLogError =
  | ForbiddenError
  | InvalidInputError
  /** No existe o ya lo borró la limpieza diaria. */
  | { readonly type: 'ErrorLogNotFound' };

/** Un error del log (ADR 0061) con su stack y su contexto. */
export class GetErrorLog {
  constructor(private readonly deps: { readonly errors: ErrorLogQuery }) {}

  async execute(
    input: GetErrorLogQuery,
    actor: Actor,
  ): Promise<Result<ErrorLogDetail, GetErrorLogError>> {
    if (!actor.can('system-health:read')) return err({ type: 'Forbidden' });
    const parsed = GetErrorLogQuerySchema.safeParse(input);
    if (!parsed.success) return err(invalidInput(parsed.error));
    const record = await this.deps.errors.find(parsed.data.id);
    if (record === undefined) return err({ type: 'ErrorLogNotFound' });
    return ok(toErrorLogDetail(record));
  }
}
