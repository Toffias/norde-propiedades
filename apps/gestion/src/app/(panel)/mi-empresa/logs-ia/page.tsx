import { ListAiLimitHitsQuerySchema } from '@norde/core/conversations/contracts';
import { Card } from '@norde/ui/components/card';
import { DataTableError } from '@norde/ui/components/data-table';
import { ErrorState } from '@norde/ui/components/error-state';
import type { Metadata } from 'next';

import { getContainer } from '../../../../container';
import { AiLimitHitsGrid } from '../../../../features/ai-monitoring/components/ai-limit-hits-grid';
import { AiMonitoringSummaryView } from '../../../../features/ai-monitoring/components/ai-monitoring-summary';
import { AI_MONITORING_ERROR_MESSAGES } from '../../../../features/ai-monitoring/messages';
import { messageForError } from '../../../../lib/errors';
import { parseListParams, type SearchParams } from '../../../../lib/list-params';
import { requireSession } from '../../../../lib/session';

export const metadata: Metadata = { title: 'Logs de IA' };

/**
 * Logs de IA (ADR 0058): cuánto gasta el agente, con qué valores corren sus topes y cada vez que
 * uno dejó a alguien sin respuesta, para saber qué variable del `.env` subir.
 */
export default async function AiLogsPage({
  searchParams,
}: {
  readonly searchParams: Promise<SearchParams>;
}) {
  const { actor } = await requireSession();
  const { value: query } = parseListParams(ListAiLimitHitsQuerySchema, await searchParams);
  const { aiMonitoring } = getContainer();

  const [summary, hits] = await Promise.all([
    aiMonitoring.summary.execute(actor),
    aiMonitoring.listHits.execute(query, actor),
  ]);

  if (summary.isErr()) {
    return (
      <ErrorState
        title="No podés ver esta sección"
        description={messageForError(summary.error, AI_MONITORING_ERROR_MESSAGES)}
      />
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <AiMonitoringSummaryView summary={summary.value} />

      <section className="flex flex-col gap-3" aria-labelledby="ai-limit-hits-title">
        <div className="flex flex-col gap-1">
          <h2 id="ai-limit-hits-title" className="text-base font-bold">
            Topes alcanzados
          </h2>
          <p className="text-sm text-muted-foreground">
            Cada vez que un tope dejó a alguien sin respuesta. Las repeticiones del mismo tope, para
            la misma persona y en la misma hora, se agrupan en una fila.
          </p>
        </div>
        {hits.isErr() ? (
          <Card className="gap-0 overflow-hidden p-0">
            <DataTableError message={messageForError(hits.error, AI_MONITORING_ERROR_MESSAGES)} />
          </Card>
        ) : (
          <AiLimitHitsGrid page={hits.value} sort={query.sort} limits={query.limit ?? []} />
        )}
      </section>
    </div>
  );
}
