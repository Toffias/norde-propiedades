'use client';

import {
  DataTable,
  type DataTableColumn,
  type DataTableProps,
  type DataTableRow,
  type DataTableSort,
} from '@norde/ui/components/data-table';
import { EMPTY_SELECTION, type DataTableSelection } from '@norde/ui/lib/data-table-selection';
import type { Route } from 'next';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  createContext,
  use,
  useCallback,
  useMemo,
  useState,
  useTransition,
  type ReactNode,
} from 'react';

import {
  prefixedParam,
  sortParam,
  withListParams,
  type ListParamChanges,
} from '../../../lib/list-params';

interface ListNavigation {
  /** Navega a la misma ruta con los params cambiados (vuelve a la página 1 si no es la página). */
  readonly setParams: (changes: ListParamChanges) => void;
  readonly pending: boolean;
}

const ListNavigationContext = createContext<ListNavigation | null>(null);

/** Para los filtros del toolbar: comparten la navegación (y el estado `pending`) con la grilla. */
export function useListNavigation(): ListNavigation {
  const navigation = use(ListNavigationContext);
  if (!navigation) {
    throw new Error(
      'useListNavigation se usa dentro de <ServerDataTable> o <ListNavigationProvider>.',
    );
  }
  return navigation;
}

/**
 * Cambia los query params de la ruta actual sin recargar la página entera. Con `paramPrefix`, los
 * params de la grilla (y los de sus filtros) llevan el prefijo: dos grillas en la misma pantalla no
 * se pisan.
 */
function useUrlNavigation(
  paramPrefix?: string,
  resetParams: readonly string[] = [],
): ListNavigation {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  // Por contenido: la lista de quien llama cambia de identidad en cada render.
  const resetKey = resetParams.join('|');

  const setParams = useCallback(
    (changes: ListParamChanges) => {
      // Misma ruta con otros query params: typedRoutes no puede verificar un string armado.
      const prefixed: ListParamChanges = {
        ...Object.fromEntries(
          (resetKey === '' ? [] : resetKey.split('|')).map((key) => [key, undefined]),
        ),
        ...Object.fromEntries(
          Object.entries(changes).map(([key, value]) => [prefixedParam(paramPrefix, key), value]),
        ),
      };
      const href = `${pathname}${withListParams(
        new URLSearchParams(searchParams),
        prefixed,
        prefixedParam(paramPrefix, 'page'),
      )}` as Route;
      startTransition(() => {
        router.replace(href, { scroll: false });
      });
    },
    [pathname, router, searchParams, paramPrefix, resetKey],
  );

  return useMemo(() => ({ setParams, pending }), [setParams, pending]);
}

/**
 * La misma navegación por URL de la grilla, para vistas que no son una tabla (tarjetas, mapa): los
 * filtros del toolbar funcionan igual.
 */
export function ListNavigationProvider({
  children,
  resetParams,
}: {
  readonly children: ReactNode;
  /**
   * Params que vuelven a su valor por defecto con cada cambio (ej. la página de las grillas con
   * prefijo que comparten estos filtros).
   */
  readonly resetParams?: readonly string[];
}) {
  const navigation = useUrlNavigation(undefined, resetParams);
  return <ListNavigationContext value={navigation}>{children}</ListNavigationContext>;
}

type ControlledProps =
  | 'onPageChange'
  | 'onPageSizeChange'
  | 'onSortChange'
  | 'pending'
  | 'selection'
  | 'onSelectionChange';

export type ServerDataTableProps<T extends DataTableRow> = Omit<
  DataTableProps<T>,
  ControlledProps
> & {
  readonly columns: readonly DataTableColumn<T>[];
  /** Muestra las casillas de selección (para acciones masivas). */
  readonly selectable?: boolean;
  /**
   * Prefijo de sus params en la URL (`offer` → `offerPage`, `offerSort`), para cuando comparte la
   * pantalla con otra grilla. La página los lee con `unprefixedParams`.
   */
  readonly paramPrefix?: string;
  /**
   * La selección la maneja quien usa la grilla (ej. para conservarla al cambiar de página). Sin
   * esto, vale para la vista actual: si cambian los params, arranca vacía.
   */
  readonly controlledSelection?: {
    readonly selection: DataTableSelection;
    readonly onSelectionChange: (selection: DataTableSelection) => void;
  };
};

/**
 * `DataTable` con el estado en la URL. La página (Server Component) parsea los params con el
 * contract de la query y pasa solo las filas de la página; cambiar de página, orden, tamaño o
 * filtro navega y el servidor vuelve a consultar.
 *
 * Las columnas tienen funciones (`cell`), así que se definen en un componente cliente de la feature
 * (ej. `ContactsGrid`) que recibe la `Page<T>` de la página.
 */
export function ServerDataTable<T extends DataTableRow>({
  selectable = false,
  paramPrefix,
  controlledSelection,
  ...props
}: ServerDataTableProps<T>) {
  const searchParams = useSearchParams();
  const navigation = useUrlNavigation(paramPrefix);
  const { setParams, pending } = navigation;

  // La selección vale para la vista actual: si cambian los params (otra página, otro filtro),
  // arranca vacía.
  const viewKey = searchParams.toString();
  const [selectionState, setSelectionState] = useState<{
    readonly viewKey: string;
    readonly selection: DataTableSelection;
  }>({ viewKey, selection: EMPTY_SELECTION });
  const selection = selectionState.viewKey === viewKey ? selectionState.selection : EMPTY_SELECTION;

  return (
    <ListNavigationContext value={navigation}>
      <DataTable
        {...props}
        pending={pending}
        onPageChange={(page) => {
          setParams({ page });
        }}
        onPageSizeChange={(pageSize) => {
          setParams({ pageSize });
        }}
        onSortChange={(sort: DataTableSort) => {
          setParams({ sort: sortParam(sort) });
        }}
        {...(controlledSelection ??
          (selectable
            ? {
                selection,
                onSelectionChange: (next: DataTableSelection) => {
                  setSelectionState({ viewKey, selection: next });
                },
              }
            : {}))}
      />
    </ListNavigationContext>
  );
}
