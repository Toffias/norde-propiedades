'use client';

import {
  AI_LIMIT_VALUES,
  type AiLimitHitItem,
  type AiLimitHitsPage,
} from '@norde/core/conversations/contracts';
import type { DataTableColumn } from '@norde/ui/components/data-table';
import Link from 'next/link';

import { formatDateTime, formatTime } from '../../../lib/format';
import { FilterMultiSelect } from '../../shared/components/list-filters';
import { ServerDataTable } from '../../shared/components/server-data-table';
import {
  AI_CHANNEL_LABELS,
  AI_LIMIT_LABELS,
  formatCountValue,
  formatLimitValue,
  hitSubject,
} from '../labels';

const LIMIT_OPTIONS = AI_LIMIT_VALUES.map((limit) => ({
  value: limit,
  label: AI_LIMIT_LABELS[limit].label,
}));

const COLUMNS: readonly DataTableColumn<AiLimitHitItem>[] = [
  {
    id: 'lastAt',
    header: 'Cuándo',
    sortable: true,
    className: 'min-w-[9rem] whitespace-normal',
    cell: (hit) => (
      <div className="flex flex-col gap-0.5">
        <span>{formatDateTime(hit.lastAt)}</span>
        {hit.hits > 1 && (
          <span className="text-xs text-muted-foreground">desde las {formatTime(hit.firstAt)}</span>
        )}
      </div>
    ),
  },
  {
    id: 'limit',
    header: 'Tope',
    className: 'min-w-[12rem] whitespace-normal',
    cell: (hit) => (
      <div className="flex flex-col gap-0.5">
        <span className="font-medium">{AI_LIMIT_LABELS[hit.limit].label}</span>
        <span className="text-xs text-muted-foreground">
          Valor: {formatLimitValue(hit.limit, hit.limitValue)}
        </span>
      </div>
    ),
  },
  {
    id: 'subject',
    header: 'A quién frenó',
    className: 'min-w-[10rem] whitespace-normal',
    cell: (hit) => (
      <div className="flex flex-col gap-0.5">
        {hit.clientId === null ? (
          <span>{hitSubject(hit)}</span>
        ) : (
          <Link href={`/contactos/${hit.clientId}`} className="text-primary hover:underline">
            {hitSubject(hit)}
          </Link>
        )}
        {hit.channel !== null && (
          <span className="text-xs text-muted-foreground">{AI_CHANNEL_LABELS[hit.channel]}</span>
        )}
      </div>
    ),
  },
  {
    id: 'hits',
    header: 'Veces',
    className: 'text-right tabular-nums',
    cell: (hit) => formatCountValue(hit.hits),
  },
];

/** Cada vez que un tope dejó a alguien sin respuesta: una fila por tope, sujeto y hora. */
export function AiLimitHitsGrid({
  page,
  sort,
  limits,
}: {
  readonly page: AiLimitHitsPage;
  readonly sort: { readonly field: string; readonly direction: 'asc' | 'desc' };
  readonly limits: readonly string[];
}) {
  return (
    <ServerDataTable
      label="Topes alcanzados"
      columns={COLUMNS}
      getRowId={(hit) => hit.id}
      rows={page.items}
      total={page.total}
      page={page.page}
      pageSize={page.pageSize}
      sort={sort}
      toolbar={
        <FilterMultiSelect
          param="limit"
          value={limits}
          label="Tope"
          anyLabel="Todos los topes"
          options={LIMIT_OPTIONS}
          className="w-full sm:w-[260px]"
        />
      }
      empty={
        limits.length === 0
          ? 'Ningún tope frenó al agente todavía.'
          : 'Ese tope no frenó al agente todavía.'
      }
    />
  );
}
