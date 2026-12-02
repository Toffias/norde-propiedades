/**
 * Un lote de los registros que un usuario tiene a cargo, en orden de ID (#248). El caso de uso pide
 * el siguiente desde el último que vio, así los que no puede tocar no se vuelven a pedir.
 */
export interface OwnedBatch {
  readonly ownerId: string;
  /** Los de ID mayor a este; sin él, desde el primero. */
  readonly afterId: string | undefined;
  readonly limit: number;
}
