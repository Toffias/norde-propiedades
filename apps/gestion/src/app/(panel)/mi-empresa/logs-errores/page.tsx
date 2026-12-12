import {
  ERROR_LOG_RETENTION_DAYS,
  ListErrorLogsQuerySchema,
} from '@norde/core/reporting/contracts';
import { Card } from '@norde/ui/components/card';
import { DataTableError } from '@norde/ui/components/data-table';
import type { Metadata } from 'next';

import { getContainer } from '../../../../container';
import { ErrorLogsGrid } from '../../../../features/error-logs/components/error-logs-grid';
import {
  ERROR_LOG_DETAIL_MESSAGES,
  ERROR_LOG_LIST_MESSAGES,
} from '../../../../features/error-logs/messages';
import { ForbiddenSection } from '../../../../features/shell/components/forbidden-section';
import { messageForError } from '../../../../lib/errors';
import { formatCount } from '../../../../lib/format';
import { parseListParams, type SearchParams } from '../../../../lib/list-params';
import { parsePanelParams } from '../../../../lib/panel-params';
import { requireSession } from '../../../../lib/session';

export const metadata: Metadata = { title: 'Logs de errores' };

/**
 * Logs de errores (ADR 0061): lo que el panel, el agente y el sitio loguearon como `error` o
 * `fatal`, para entender una falla sin entrar al servidor. Solo para quien ve el diagnóstico del
 * sistema (el Administrador).
 */
export default async function ErrorLogsPage({
  searchParams,
}: {
  readonly searchParams: Promise<SearchParams>;
}) {
  const { actor } = await requireSession();
  const params = await searchParams;
  const { value: query, invalidKeys } = parseListParams(ListErrorLogsQuerySchema, params);
  const panel = parsePanelParams(params);
  const { systemHealth } = getContainer();
  const [errors, error] = await Promise.all([
    systemHealth.listErrorLogs.execute(query, actor),
    panel?.kind === 'edit' ? systemHealth.getErrorLog.execute({ id: panel.id }, actor) : undefined,
  ]);

  if (errors.isErr()) {
    if (errors.error.type === 'Forbidden') return <ForbiddenSection />;
    return (
      <Card className="gap-0 overflow-hidden p-0">
        <DataTableError message={messageForError(errors.error, ERROR_LOG_LIST_MESSAGES)} />
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        {formatCount(errors.value.total, 'error', 'errores')} del panel, el agente y el sitio. Se
        guardan {ERROR_LOG_RETENTION_DAYS} días, con los teléfonos, emails y documentos
        enmascarados.
      </p>

      {invalidKeys.length > 0 && (
        <p role="status" className="text-sm text-muted-foreground">
          Algunos parámetros de la dirección no eran válidos ({invalidKeys.join(', ')}) y se usaron
          los valores por defecto.
        </p>
      )}

      <Card className="gap-0 overflow-hidden p-0">
        <ErrorLogsGrid
          rows={errors.value.items}
          total={errors.value.total}
          page={errors.value.page}
          pageSize={errors.value.pageSize}
          sort={query.sort}
          filters={{
            apps: query.app ?? [],
            levels: query.level ?? [],
            from: query.from ?? '',
            to: query.to ?? '',
          }}
          detail={
            panel?.kind !== 'edit' || error === undefined
              ? undefined
              : error.isErr()
                ? {
                    id: panel.id,
                    ok: false,
                    message: messageForError(error.error, ERROR_LOG_DETAIL_MESSAGES),
                  }
                : { id: panel.id, ok: true, value: error.value }
          }
        />
      </Card>
    </div>
  );
}
