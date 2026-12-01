import type { AiLimitStatus, AiMonitoringSummary } from '@norde/core/conversations/contracts';
import { KpiCard, type KpiTone } from '@norde/ui/components/kpi-card';
import { SectionCard } from '@norde/ui/components/section-card';
import { StatusPill } from '@norde/ui/components/status-pill';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@norde/ui/components/table';
import { BotIcon, GaugeIcon, GlobeIcon, MessageSquareIcon } from 'lucide-react';

import { formatDateTime } from '../../../lib/format';
import {
  AI_LIMIT_LABELS,
  AI_LIMIT_SOURCE_LABELS,
  formatCountValue,
  formatLimitValue,
  formatMicroUsd,
} from '../labels';

/** Qué tan cerca del tope está un consumo: aviso desde el 80 %, rojo al alcanzarlo. */
function usageTone(used: number, limit: number | null): KpiTone {
  if (limit === null || limit <= 0) return 'default';
  if (used >= limit) return 'negative';
  return used / limit >= 0.8 ? 'warning' : 'default';
}

function percent(used: number, limit: number): string {
  return `${Math.round((used / limit) * 100).toString()} %`;
}

function limitValue(summary: AiMonitoringSummary, limit: AiLimitStatus['limit']) {
  return summary.limits.find((status) => status.limit === limit)?.value ?? null;
}

/** "de 3.000 · 30 %" debajo de un consumo. La variable está en la tabla de topes. */
function ofLimit(used: number, limit: number | null, format: (value: number) => string): string {
  if (limit === null) return 'Tope sin informar';
  const share = limit > 0 ? ` · ${percent(used, limit)}` : '';
  return `de ${format(limit)}${share}`;
}

/** Arriba de "Logs de IA": consumo de las últimas 24 h y cada tope con su variable. */
export function AiMonitoringSummaryView({ summary }: { readonly summary: AiMonitoringSummary }) {
  const budget = limitValue(summary, 'daily_budget');
  const spentCents = Number(summary.spentMicroUsd / 10_000n);
  const outbound = limitValue(summary, 'whatsapp_outbound_per_day');
  const replies = limitValue(summary, 'web_chat_replies_per_day');

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Gasto en OpenAI · 24 h"
          icon={GaugeIcon}
          value={formatMicroUsd(summary.spentMicroUsd)}
          tone={usageTone(spentCents, budget)}
          foot={ofLimit(spentCents, budget, (cents) => formatLimitValue('daily_budget', cents))}
        />
        <KpiCard
          label="Turnos del agente · 24 h"
          icon={BotIcon}
          value={formatCountValue(summary.turns)}
          tone={summary.failedTurns > 0 ? 'warning' : 'default'}
          foot={`${formatCountValue(summary.failedTurns)} fallidos · ${formatCountValue(summary.transcriptions)} audios transcritos`}
        />
        <KpiCard
          label="Envíos de WhatsApp · 24 h"
          icon={MessageSquareIcon}
          value={formatCountValue(summary.whatsappOutbound)}
          tone={usageTone(summary.whatsappOutbound, outbound)}
          foot={ofLimit(summary.whatsappOutbound, outbound, formatCountValue)}
        />
        <KpiCard
          label="Respuestas del chat · 24 h"
          icon={GlobeIcon}
          value={formatCountValue(summary.webChatReplies)}
          tone={usageTone(summary.webChatReplies, replies)}
          foot={ofLimit(summary.webChatReplies, replies, formatCountValue)}
        />
      </div>

      <SectionCard title="Topes y variables" icon={GaugeIcon} bodyClassName="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tope</TableHead>
              <TableHead className="hidden md:table-cell">Dónde se configura</TableHead>
              <TableHead className="text-right">Valor</TableHead>
              <TableHead className="text-right">24 h</TableHead>
              <TableHead className="hidden text-right sm:table-cell">7 días</TableHead>
              <TableHead className="hidden lg:table-cell">Última vez</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {summary.limits.map((status) => (
              <TableRow key={status.limit}>
                <TableCell className="min-w-[14rem] whitespace-normal">
                  <div className="flex flex-col gap-0.5">
                    <span className="font-medium">{AI_LIMIT_LABELS[status.limit].label}</span>
                    <code className="text-xs break-all text-muted-foreground">
                      {status.variable}
                    </code>
                    <span className="text-xs text-muted-foreground">
                      {AI_LIMIT_LABELS[status.limit].description}
                    </span>
                  </div>
                </TableCell>
                <TableCell className="hidden md:table-cell">
                  {AI_LIMIT_SOURCE_LABELS[status.source]}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatLimitValue(status.limit, status.value)}
                </TableCell>
                <TableCell className="text-right">
                  {status.hits24h > 0 ? (
                    <StatusPill tone="amber">{formatCountValue(status.hits24h)}</StatusPill>
                  ) : (
                    <span className="text-muted-foreground tabular-nums">0</span>
                  )}
                </TableCell>
                <TableCell className="hidden text-right tabular-nums sm:table-cell">
                  {formatCountValue(status.hits7d)}
                </TableCell>
                <TableCell className="hidden lg:table-cell">
                  {formatDateTime(status.lastHitAt)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </SectionCard>

      <p className="text-xs text-muted-foreground">
        El gasto es una estimación con los precios del <code>.env</code> del agente. Cada app
        informa sus topes al arrancar:{' '}
        {(['agent', 'web'] as const)
          .map(
            (source) =>
              `${AI_LIMIT_SOURCE_LABELS[source]} ${
                summary.reportedAt[source] === null
                  ? 'todavía no los informó'
                  : `el ${formatDateTime(summary.reportedAt[source])}`
              }`,
          )
          .join('; ')}
        . Para cambiar un valor, editá la variable en el <code>.env</code> de esa app y reiniciala.
      </p>
    </div>
  );
}
