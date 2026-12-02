import type { PortfolioReassignment, PortfolioReassignmentId } from './portfolio-reassignment';

export interface PortfolioReassignmentRepository {
  /**
   * Dentro de una transacción bloquea la fila hasta el final: las dos partes que terminan a la vez
   * no se pisan.
   */
  findById(id: PortfolioReassignmentId): Promise<PortfolioReassignment | undefined>;
  /** `actorId` queda como autor del alta o de la edición (`created_by` / `updated_by`). */
  save(reassignment: PortfolioReassignment, actorId: string): Promise<void>;
}
