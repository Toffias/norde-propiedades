'use client';

import {
  ERROR_LOG_APPS,
  ERROR_LOG_LEVELS,
  type ErrorLogApp,
  type ErrorLogDetail,
  type ErrorLogItem,
  type ErrorLogLevel,
} from '@norde/core/reporting/contracts';
import type { DataTableColumn } from '@norde/ui/components/data-table';
import { RowAction, RowActions } from '@norde/ui/components/row-actions';
import { EyeIcon } from 'lucide-react';
import { useMemo } from 'react';

import { formatDateTime } from '../../../lib/format';
import type { PanelData } from '../../../lib/panel-params';
import { usePanel } from '../../shared/components/entity-sheet';
import { FilterDateRange, FilterMultiSelect } from '../../shared/components/list-filters';
import { ServerDataTable } from '../../shared/components/server-data-table';
import { ERROR_LOG_APP_LABELS, ERROR_LOG_LEVEL_LABELS } from '../labels';

import { ErrorLevelBadge } from './error-level-badge';
import { ErrorLogSheet } from './error-log-sheet';

const APP_OPTIONS = ERROR_LOG_APPS.map((app) => ({ value: app, label: ERROR_LOG_APP_LABELS[app] }));
const LEVEL_OPTIONS = ERROR_LOG_LEVELS.map((level) => ({
  value: level,
  label: ERROR_LOG_LEVEL_LABELS[level],
}));

/** Los errores que loguearon las apps (ADR 0061). La fila abre el detalle con el stack. */
export function ErrorLogsGrid({
  rows,
  total,
  page,
  pageSize,
  sort,
  filters,
  detail,
}: {
  readonly rows: readonly ErrorLogItem[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly sort: { readonly field: string; readonly direction: 'asc' | 'desc' };
  readonly filters: {
    readonly apps: readonly ErrorLogApp[];
    readonly levels: readonly ErrorLogLevel[];
    readonly from: string;
    readonly to: string;
  };
  readonly detail: PanelData<ErrorLogDetail> | undefined;
}) {
  const navigation = usePanel();
  const { openEdit } = navigation;
  const filtered =
    filters.apps.length > 0 ||
    filters.levels.length > 0 ||
    filters.from !== '' ||
    filters.to !== '';

  const columns = useMemo(
    (): readonly DataTableColumn<ErrorLogItem>[] => [
      {
        id: 'occurredAt',
        header: 'Cuándo',
        sortable: true,
        className: 'w-[150px] whitespace-nowrap tabular-nums',
        cell: (error) => formatDateTime(error.occurredAt),
      },
      {
        id: 'app',
        header: 'App',
        showFrom: 'md',
        className: 'w-[130px]',
        cell: (error) => ERROR_LOG_APP_LABELS[error.app],
      },
      {
        id: 'level',
        header: 'Nivel',
        showFrom: 'md',
        className: 'w-[90px]',
        cell: (error) => <ErrorLevelBadge level={error.level} />,
      },
      {
        id: 'message',
        header: 'Error',
        className: 'min-w-[14rem] whitespace-normal',
        cell: (error) => (
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="font-medium break-words">{error.message}</span>
            {error.errorMessage !== undefined && error.errorMessage !== error.message && (
              <span className="line-clamp-2 font-mono text-xs break-words text-muted-foreground">
                {error.errorType === undefined
                  ? error.errorMessage
                  : `${error.errorType}: ${error.errorMessage}`}
              </span>
            )}
            {/* En mobile no hay columnas de app ni nivel: van debajo. */}
            <span className="text-xs text-muted-foreground md:hidden">
              {ERROR_LOG_APP_LABELS[error.app]} · {ERROR_LOG_LEVEL_LABELS[error.level]}
            </span>
          </div>
        ),
      },
      {
        id: 'actions',
        header: 'Acciones',
        hideHeader: true,
        className: 'w-[60px] text-right',
        cell: (error) => (
          <RowActions>
            <RowAction
              icon={EyeIcon}
              label="Ver detalle"
              onClick={() => {
                openEdit(error.id);
              }}
            />
          </RowActions>
        ),
      },
    ],
    [openEdit],
  );

  return (
    <>
      <ServerDataTable
        label="Logs de errores"
        columns={columns}
        rows={rows}
        total={total}
        page={page}
        pageSize={pageSize}
        sort={sort}
        getRowId={(error) => error.id}
        toolbar={
          <>
            <FilterMultiSelect
              param="app"
              value={filters.apps}
              label="App"
              anyLabel="Todas las apps"
              options={APP_OPTIONS}
              className="w-full sm:w-[200px]"
            />
            <FilterMultiSelect
              param="level"
              value={filters.levels}
              label="Nivel"
              anyLabel="Todos los niveles"
              options={LEVEL_OPTIONS}
              className="w-full sm:w-[180px]"
            />
            <FilterDateRange
              label="Fecha"
              from={{ param: 'from', value: filters.from }}
              to={{ param: 'to', value: filters.to }}
            />
          </>
        }
        empty={
          filtered
            ? 'No hay errores que coincidan con los filtros.'
            : 'No hubo errores en los últimos 30 días.'
        }
      />
      <ErrorLogSheet navigation={navigation} detail={detail} />
    </>
  );
}
