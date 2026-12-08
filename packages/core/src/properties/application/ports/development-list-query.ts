import type { PageSlice } from '../../../shared';
import type {
  ConstructionStatusValue,
  Currency,
  DevelopmentMapPin,
  DevelopmentRow,
  DevelopmentSortField,
  DevelopmentStatusValue,
  DevelopmentType,
  DevelopmentViewValue,
} from '../../contracts';
import type { CountRange } from '../../domain/public-search';

import type { BoundingBox, ListedCover } from './panel-property-list-query';

/** Los filtros del listado de emprendimientos, ya validados. */
export interface DevelopmentListCriteria {
  readonly view: DevelopmentViewValue;
  /** Código, nombre, dirección o desarrollista, sin distinguir mayúsculas ni acentos. */
  readonly text: string | undefined;
  // Los de varios valores: alcanza con que coincida uno. `undefined`: sin filtro.
  readonly status: readonly DevelopmentStatusValue[] | undefined;
  readonly developmentType: readonly DevelopmentType[] | undefined;
  readonly constructionStatus: readonly ConstructionStatusValue[] | undefined;
  readonly tagId: string | undefined;
  /**
   * Por las unidades: los que tienen alguna unidad (no borrada) que cumple a la vez los ambientes
   * y el precio. Sin rangos ni precio, sin filtro.
   */
  readonly units?: DevelopmentUnitFilter | undefined;
  /** Solo los que tienen alguno de estos códigos (por `developments_code_uq`). */
  readonly codes?: readonly string[];
  readonly sort: { readonly field: DevelopmentSortField; readonly direction: 'asc' | 'desc' };
  readonly offset: number;
  readonly limit: number;
}

/** Ambientes y precio de las unidades: alcanza con que una unidad cumpla los dos. */
export interface DevelopmentUnitFilter {
  readonly roomRanges: readonly CountRange[] | undefined;
  /** Precio de alguna operación de la unidad, en esa moneda. */
  readonly price:
    | {
        readonly currency: Currency;
        readonly minCents: bigint | undefined;
        readonly maxCents: bigint | undefined;
      }
    | undefined;
}

/** Los filtros que comparten el listado y el mapa. */
export type DevelopmentFilterCriteria = Pick<
  DevelopmentListCriteria,
  'text' | 'status' | 'developmentType' | 'constructionStatus' | 'tagId' | 'units'
>;

/** Fila tal como sale de la base: quién borró, solo por ID, y la portada con su clave. */
export type DevelopmentListItem = Omit<DevelopmentRow, 'deletedBy' | 'cover'> & {
  readonly deletedBy: string | undefined;
  readonly cover: ListedCover | undefined;
};

/** Puerto de consulta del listado de emprendimientos: SQL paginado en infra. */
export interface DevelopmentListQuery {
  search(criteria: DevelopmentListCriteria): Promise<PageSlice<DevelopmentListItem>>;
  /**
   * Los activos con coordenadas dentro del rectángulo que cumplen los filtros, los actualizados
   * más recientemente primero, hasta `limit`. `total` cuenta todos los del área.
   */
  mapPins(
    criteria: DevelopmentFilterCriteria,
    area: BoundingBox,
    limit: number,
  ): Promise<PageSlice<DevelopmentMapPin>>;
}
