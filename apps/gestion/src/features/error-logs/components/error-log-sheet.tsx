'use client';

import type { ErrorLogDetail } from '@norde/core/reporting/contracts';
import { SheetBody } from '@norde/ui/components/sheet';
import type { ReactNode } from 'react';

import { formatDateTime } from '../../../lib/format';
import type { PanelData } from '../../../lib/panel-params';
import {
  EntitySheet,
  SheetError,
  SheetLoading,
  useLastDefined,
  type PanelNavigation,
} from '../../shared/components/entity-sheet';
import { ERROR_LOG_APP_LABELS } from '../labels';

import { ErrorLevelBadge } from './error-level-badge';

/** El detalle de un error, de solo lectura: el stack y dónde pasó. */
export function ErrorLogSheet({
  navigation,
  detail,
}: {
  readonly navigation: PanelNavigation;
  readonly detail: PanelData<ErrorLogDetail> | undefined;
}) {
  const { panel, close } = navigation;
  const shown = useLastDefined(panel);
  const data = useLastDefined(detail);
  const ready = shown?.kind === 'edit' && data?.id === shown.id ? data : undefined;

  return (
    <EntitySheet
      open={panel?.kind === 'edit'}
      onClose={close}
      width="wide"
      title="Detalle del error"
      description={ready?.ok === true ? formatDateTime(ready.value.occurredAt) : undefined}
    >
      {ready === undefined ? (
        <SheetLoading />
      ) : ready.ok ? (
        <ErrorLogBody error={ready.value} />
      ) : (
        <SheetError message={ready.message} />
      )}
    </EntitySheet>
  );
}

function ErrorLogBody({ error }: { readonly error: ErrorLogDetail }) {
  return (
    <SheetBody scroll>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-muted-foreground">App</dt>
        <dd>{ERROR_LOG_APP_LABELS[error.app]}</dd>
        <dt className="text-muted-foreground">Nivel</dt>
        <dd>
          <ErrorLevelBadge level={error.level} />
        </dd>
        <dt className="text-muted-foreground">Mensaje</dt>
        <dd className="break-words">{error.message}</dd>
        {error.errorType !== undefined && (
          <>
            <dt className="text-muted-foreground">Tipo</dt>
            <dd className="font-mono break-words">{error.errorType}</dd>
          </>
        )}
        {error.errorMessage !== undefined && (
          <>
            <dt className="text-muted-foreground">Error</dt>
            <dd className="font-mono break-words">{error.errorMessage}</dd>
          </>
        )}
      </dl>

      {error.context !== undefined && (
        <Block title="Contexto">{JSON.stringify(error.context, null, 2)}</Block>
      )}
      {error.stack === undefined ? (
        <p className="text-sm text-muted-foreground">Este error no trajo stack.</p>
      ) : (
        <Block title="Stack">{error.stack}</Block>
      )}
    </SheetBody>
  );
}

function Block({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-sm font-bold">{title}</h3>
      <pre className="max-h-[50vh] overflow-auto rounded-md border bg-muted p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words text-foreground">
        {children}
      </pre>
    </section>
  );
}
