'use client';

import type { HistoryEntryRow, HistoryPage } from '@norde/core/audit/contracts';
import type { DataTableColumn } from '@norde/ui/components/data-table';
import { DateRangePicker } from '@norde/ui/components/date-range-picker';
import { Label } from '@norde/ui/components/label';
import { useId } from 'react';

import { formatDateTime } from '../../../lib/format';
import { HistoryChanges, type HistoryFormat } from '../../shared/components/audit-history-grid';
import { ServerDataTable, useListNavigation } from '../../shared/components/server-data-table';
import {
  CLIENT_HISTORY_ACTION_LABELS,
  clientHistoryFieldLabel,
  formatClientHistoryValue,
} from '../history-format';

function actorName(entry: HistoryEntryRow): string {
  if (entry.actor.id.startsWith('system:')) {
    return entry.source === 'agent' ? 'El agente de IA' : 'El sistema';
  }
  return entry.actor.name ?? 'Un usuario inactivo';
}

const FORMAT: HistoryFormat = {
  actionLabels: CLIENT_HISTORY_ACTION_LABELS,
  fieldLabel: clientHistoryFieldLabel,
  formatValue: formatClientHistoryValue,
};

function Filters({
  from,
  to,
}: {
  readonly from: string | undefined;
  readonly to: string | undefined;
}) {
  const id = useId();
  const { setParams } = useListNavigation();
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-period`} className="text-xs">
          Período
        </Label>
        <DateRangePicker
          id={`${id}-period`}
          label="Período"
          value={{ from: from ?? '', to: to ?? '' }}
          onChange={(range) => {
            setParams({ from: range.from, to: range.to });
          }}
          className="h-8 w-60"
        />
      </div>
    </div>
  );
}

/** La pestaña Historial del contacto: quién cambió qué y cuándo, paginada en el servidor. */
export function ClientHistoryGrid({
  page,
  from,
  to,
}: {
  readonly page: HistoryPage<HistoryEntryRow>;
  readonly from: string | undefined;
  readonly to: string | undefined;
}) {
  const columns: readonly DataTableColumn<HistoryEntryRow>[] = [
    {
      id: 'occurredAt',
      header: 'Fecha',
      className: 'w-40 align-top whitespace-nowrap',
      cell: (entry) => (
        <span className="text-muted-foreground tabular-nums">
          {formatDateTime(entry.occurredAt)}
        </span>
      ),
    },
    {
      id: 'change',
      header: 'Cambio',
      cell: (entry) => (
        <div className="min-w-0 whitespace-normal">
          <p className="text-sm">
            <span className="font-medium">{actorName(entry)}</span>{' '}
            {CLIENT_HISTORY_ACTION_LABELS[entry.action] ?? entry.action}
          </p>
          <HistoryChanges changes={entry.changes} format={FORMAT} references={page.references} />
        </div>
      ),
    },
  ];

  return (
    <ServerDataTable
      label="Historial del contacto"
      columns={columns}
      getRowId={(entry) => entry.id}
      rows={page.items}
      total={page.total}
      page={page.page}
      pageSize={page.pageSize}
      toolbar={<Filters from={from} to={to} />}
      empty="No hay cambios con estos filtros."
    />
  );
}
