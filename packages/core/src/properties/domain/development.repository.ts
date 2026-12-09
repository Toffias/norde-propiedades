import type { OwnedBatch } from '../../shared/domain/owned-batch';
import type { OwnerBranchMove } from '../../shared/domain/owner-branch-move';
import type { Development, DevelopmentId } from './development';

export interface DevelopmentRepository {
  /** También los de la papelera. */
  findById(id: DevelopmentId): Promise<Development | undefined>;
  /** Por su código de referencia, también los de la papelera. */
  findByCode(code: string): Promise<Development | undefined>;
  /** El destacado en la web, si hay uno (a lo sumo uno: índice único). */
  findFeatured(): Promise<Development | undefined>;
  /** Cuántas unidades activas (fuera de la papelera) tiene. */
  countActiveUnits(id: DevelopmentId): Promise<number>;
  /** Cuántas de esas unidades están disponibles (estado `available`). */
  countAvailableUnits(id: DevelopmentId): Promise<number>;
  save(development: Development, actorId: string): Promise<void>;
  /** Mueve un lote de los de un dueño a su sucursal nueva (#221). Devuelve los IDs movidos. */
  moveOwnerBranch(move: OwnerBranchMove): Promise<readonly DevelopmentId[]>;
  /** Un lote de los que captó un usuario, fuera de la papelera (#248). */
  findIdsByProducer(batch: OwnedBatch): Promise<readonly DevelopmentId[]>;
}
