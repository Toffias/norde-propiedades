import type { HistoryReferenceKind } from '../../contracts';

/** Los IDs a nombrar, agrupados por lo que referencian. */
export type HistoryReferenceRequest = ReadonlyMap<HistoryReferenceKind, readonly string[]>;

/**
 * Los nombres de los IDs que aparecen en el historial (usuarios, sucursales, contactos, ubicaciones,
 * propiedades, emprendimientos, tasaciones, etiquetas y roles), en una consulta por tipo. Los borrados lógicos
 * se nombran igual; lo que ya no existe (un contacto suprimido) no vuelve.
 */
export interface HistoryReferenceNames {
  names(request: HistoryReferenceRequest): Promise<ReadonlyMap<string, string>>;
}
