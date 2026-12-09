import { accessScope, OWNERSHIP_RULES } from '../../../identity';
import {
  auditAction,
  diffChanges,
  err,
  ok,
  type Actor,
  type AuditEntry,
  type Clock,
  type Result,
} from '../../../shared';
import {
  SetDevelopmentFeaturedInputSchema,
  type SetDevelopmentFeaturedInput,
} from '../../contracts';
import type {
  Development,
  DevelopmentInTrashError,
  DevelopmentNotMarketingError,
} from '../../domain/development';
import {
  developmentAuditState,
  developmentTarget,
  findDevelopment,
  type EditDevelopmentError,
} from '../development-support';
import type { PropertiesTransaction, PropertiesUnitOfWork } from '../ports/properties-transaction';
import { invalidInput } from '../property-support';

export type SetDevelopmentFeaturedError =
  EditDevelopmentError | DevelopmentInTrashError | DevelopmentNotMarketingError;

/**
 * Destaca un emprendimiento en la web (la ventana de bienvenida de la primera visita) o lo saca de
 * destacado. Hay uno solo: destacar uno saca al anterior, en la misma transacción. Como toca un
 * emprendimiento que puede ser de otro, pide editar todos (`developments:update-all`).
 */
export class SetDevelopmentFeatured {
  constructor(
    private readonly deps: { readonly uow: PropertiesUnitOfWork; readonly clock: Clock },
  ) {}

  async execute(
    input: SetDevelopmentFeaturedInput,
    actor: Actor,
  ): Promise<Result<void, SetDevelopmentFeaturedError>> {
    if (accessScope(actor, OWNERSHIP_RULES.developmentsUpdate) !== 'all') {
      return err({ type: 'Forbidden' });
    }
    const parsed = SetDevelopmentFeaturedInputSchema.safeParse(input);
    if (!parsed.success) return err(invalidInput(parsed.error));
    const { developmentId, featured } = parsed.data;
    const now = this.deps.clock.now();

    return this.deps.uow.run(async (tx): Promise<Result<void, SetDevelopmentFeaturedError>> => {
      const development = await findDevelopment(tx.developments, developmentId);
      if (!development) return err({ type: 'DevelopmentNotFound' });
      const target = this.change(actor, development, featured, now);
      if (target.isErr()) return err(target.error);
      if (target.value === undefined) return ok(undefined);

      // El anterior se guarda primero: el índice único no admite dos destacados a la vez.
      if (featured) {
        const previous = await tx.developments.findFeatured();
        if (previous && previous.id !== development.id) {
          const unset = this.change(actor, previous, false, now);
          if (unset.isErr()) return err(unset.error);
          if (unset.value !== undefined) await this.save(tx, actor, previous, unset.value);
        }
      }
      await this.save(tx, actor, development, target.value);
      return ok(undefined);
    });
  }

  /** Cambia el destacado de uno y devuelve su entrada de historial, o `undefined` si ya estaba así. */
  private change(
    actor: Actor,
    development: Development,
    featured: boolean,
    now: Date,
  ): Result<AuditEntry | undefined, DevelopmentInTrashError | DevelopmentNotMarketingError> {
    const before = developmentAuditState(development);
    const changed = development.setFeatured(featured, now);
    if (changed.isErr()) return err(changed.error);
    if (!changed.value) return ok(undefined);
    return ok(
      auditAction(
        actor,
        developmentTarget(
          featured ? 'development.featured' : 'development.unfeatured',
          development,
        ),
        diffChanges(before, developmentAuditState(development)),
      ),
    );
  }

  private async save(
    tx: PropertiesTransaction,
    actor: Actor,
    development: Development,
    entry: AuditEntry,
  ): Promise<void> {
    await tx.developments.save(development, actor.id);
    await tx.events.publish(development.pullEvents());
    await tx.audit.record(entry);
  }
}
