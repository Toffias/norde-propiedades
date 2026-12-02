import { AggregateRoot } from '../../shared/domain/aggregate-root';
import type { DomainEvent } from '../../shared/domain/domain-event';
import type { Id } from '../../shared/domain/id';
import { err, ok, type Result } from '../../shared/domain/result';

export type PortfolioReassignmentId = Id<'PortfolioReassignment'>;

export const PORTFOLIO_REASSIGNMENT_STATUSES = ['running', 'done', 'failed'] as const;
export type PortfolioReassignmentStatus = (typeof PORTFOLIO_REASSIGNMENT_STATUSES)[number];

/**
 * Cada módulo pasa lo suyo: `clients` los contactos y las oportunidades abiertas, `properties` las
 * propiedades y los emprendimientos que captó.
 */
export const PORTFOLIO_PARTS = ['clients', 'properties'] as const;
export type PortfolioPart = (typeof PORTFOLIO_PARTS)[number];

/**
 * Por qué un módulo no pudo pasar su parte: el usuario destino ya no está activo, o quien la pidió
 * ya no tiene acceso.
 */
export const PORTFOLIO_REASSIGNMENT_FAILURES = [
  'target_unavailable',
  'requester_unavailable',
] as const;
export type PortfolioReassignmentFailure = (typeof PORTFOLIO_REASSIGNMENT_FAILURES)[number];

/**
 * Lo que pasó un módulo: cuántos de cada cosa (`clients`, `opportunities`, `properties`,
 * `developments`) y cuántos salteó porque no se podían pasar.
 */
export interface PortfolioPartResult {
  readonly moved: Readonly<Record<string, number>>;
  readonly skipped: number;
  readonly failure: PortfolioReassignmentFailure | undefined;
}

export interface PortfolioReassignmentSnapshot {
  readonly id: PortfolioReassignmentId;
  /** Usuarios de identity, por ID. */
  readonly fromUserId: string;
  readonly toUserId: string;
  readonly status: PortfolioReassignmentStatus;
  /** Las partes que ya terminaron. */
  readonly parts: Readonly<Partial<Record<PortfolioPart, PortfolioPartResult>>>;
  readonly requestedBy: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly finishedAt: Date | undefined;
}

export type PortfolioReassignmentRequested = DomainEvent<
  'identity.portfolio_reassignment_requested',
  {
    readonly reassignmentId: string;
    readonly fromUserId: string;
    readonly toUserId: string;
    readonly requestedBy: string;
  }
>;

export interface SameUserReassignmentError {
  readonly type: 'SameUser';
}

/**
 * La reasignación de la cartera de un usuario a otro (#248): todo lo que tiene a cargo pasa al
 * destino. Nace en curso; cada módulo pasa su parte en un job y avisa cuando termina. Con las dos
 * partes, termina: con error si alguna falló. Queda guardada para verse en los procesos en segundo
 * plano del panel.
 */
export class PortfolioReassignment extends AggregateRoot<
  PortfolioReassignmentId,
  PortfolioReassignmentRequested
> {
  #state: Omit<PortfolioReassignmentSnapshot, 'id'>;

  private constructor(
    id: PortfolioReassignmentId,
    state: Omit<PortfolioReassignmentSnapshot, 'id'>,
  ) {
    super(id);
    this.#state = state;
  }

  static request(input: {
    readonly id: PortfolioReassignmentId;
    readonly fromUserId: string;
    readonly toUserId: string;
    readonly requestedBy: string;
    readonly now: Date;
  }): Result<PortfolioReassignment, SameUserReassignmentError> {
    if (input.fromUserId === input.toUserId) return err({ type: 'SameUser' });
    const reassignment = new PortfolioReassignment(input.id, {
      fromUserId: input.fromUserId,
      toUserId: input.toUserId,
      status: 'running',
      parts: {},
      requestedBy: input.requestedBy,
      createdAt: input.now,
      updatedAt: input.now,
      finishedAt: undefined,
    });
    reassignment.record({
      type: 'identity.portfolio_reassignment_requested',
      aggregateId: input.id,
      occurredAt: input.now,
      payload: {
        reassignmentId: input.id,
        fromUserId: input.fromUserId,
        toUserId: input.toUserId,
        requestedBy: input.requestedBy,
      },
    });
    return ok(reassignment);
  }

  static restore(snapshot: PortfolioReassignmentSnapshot): PortfolioReassignment {
    const { id, ...state } = snapshot;
    return new PortfolioReassignment(id, state);
  }

  get status(): PortfolioReassignmentStatus {
    return this.#state.status;
  }

  get fromUserId(): string {
    return this.#state.fromUserId;
  }

  get toUserId(): string {
    return this.#state.toUserId;
  }

  /**
   * Registra lo que pasó un módulo. Una parte ya registrada no se vuelve a contar (el job se
   * reintentó): devuelve `false`. Con las dos, termina.
   */
  recordPart(part: PortfolioPart, result: PortfolioPartResult, now: Date): boolean {
    if (this.#state.parts[part] !== undefined) return false;
    const parts = { ...this.#state.parts, [part]: result };
    const finished = PORTFOLIO_PARTS.every((p) => parts[p] !== undefined);
    const failed = PORTFOLIO_PARTS.some((p) => parts[p]?.failure !== undefined);
    this.#state = {
      ...this.#state,
      parts,
      status: finished ? (failed ? 'failed' : 'done') : 'running',
      finishedAt: finished ? now : undefined,
      updatedAt: now,
    };
    return true;
  }

  toSnapshot(): PortfolioReassignmentSnapshot {
    return { id: this.id, ...this.#state };
  }
}
