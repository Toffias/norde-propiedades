import { SectionCard } from '@norde/ui/components/section-card';
import { cn } from '@norde/ui/lib/utils';
import {
  ActivityIcon,
  ArrowDownLeftIcon,
  ArrowUpRightIcon,
  ChevronRightIcon,
  SearchIcon,
  RefreshCwIcon,
} from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';

import type { Container } from '../../../container';
import type { SearchParams } from '../../../lib/list-params';

type ListTraffic = NonNullable<Container['portals']>['listMercadoLibreTraffic'];

/** Lo que cambia entre un portal y otro. */
export interface PortalActivityTexts {
  readonly path: '/mi-empresa/actividad-mercadolibre' | '/mi-empresa/actividad-zonaprop';
  readonly portal: string;
  /** El portal en el filtro "Solicitudes a …". */
  readonly shortName: string;
  readonly searchHint: string;
}

const filters = [
  ['', 'Todo'],
  ['api', 'Solicitudes'],
  ['writes', 'Envíos de datos'],
  ['webhook', 'Notificaciones'],
  ['errors', 'Errores HTTP y de red'],
] as const;
const date = new Intl.DateTimeFormat('es-AR', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
  timeZone: 'America/Argentina/Buenos_Aires',
});
const button =
  'inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium hover:bg-muted';

function Status({ value }: { readonly value: number | null }) {
  return (
    <span
      className={cn(
        'rounded-md px-2 py-1 font-mono text-xs font-semibold',
        value === null || value >= 400
          ? 'bg-destructive/10 text-destructive'
          : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
      )}
    >
      {value ?? 'Sin HTTP'}
    </span>
  );
}

function Payload({ label, body }: { readonly label: string; readonly body: string }) {
  return (
    <div className="min-w-0">
      <h3 className="mb-2 text-sm font-semibold">{label}</h3>
      <pre className="max-h-96 overflow-auto rounded-lg border bg-muted/40 p-4 font-mono text-xs leading-5 whitespace-pre-wrap break-all">
        {body || 'Sin cuerpo'}
      </pre>
    </div>
  );
}

/** Lo que Norde le mandó a un portal y lo que recibió de él, con su detalle. */
export async function PortalActivity({
  texts: { path, portal, shortName, searchHint },
  list,
  searchParams,
}: {
  readonly texts: PortalActivityTexts;
  readonly list: ListTraffic;
  readonly searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const q =
    typeof params.q === 'string'
      ? params.q.trim().slice(0, 120).replaceAll(String.fromCharCode(0), '')
      : '';
  const kind = filters.find(([key]) => key === params.kind)?.[0] ?? '';
  const page =
    typeof params.page === 'string' && /^[1-9]\d{0,4}$/.test(params.page) ? Number(params.page) : 1;
  const selected = typeof params.id === 'string' ? params.id : '';
  const { rows, detail, errors, total, days, webhooks, pageSize } = await list({
    q,
    kind,
    page,
    selected,
  });
  const inbound = detail?.direction === 'webhook';
  function url(n: number, filter: string, id?: string): Route {
    const query = new URLSearchParams();
    if (q) query.set('q', q);
    if (filter) query.set('kind', filter);
    if (n > 1) query.set('page', String(n));
    if (id) query.set('id', id);
    return (path + '?' + query.toString()) as Route;
  }
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <SectionCard title={`Actividad de ${portal}`} icon={ActivityIcon}>
        <div className="flex flex-col gap-4">
          <p className="text-sm text-muted-foreground">
            Últimos {days} días · Hora argentina · Se ocultan credenciales y datos privados. Los
            cuerpos extensos se recortan.
          </p>
          <form action={path} className="flex flex-wrap gap-2">
            <input type="hidden" name="kind" value={kind} />
            <input
              key={q}
              name="q"
              aria-label="Buscar actividad"
              defaultValue={q}
              maxLength={120}
              placeholder={searchHint}
              className="min-w-0 grow rounded-lg border bg-background px-3 py-2 text-sm sm:min-w-72"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
            >
              <SearchIcon className="size-4" aria-hidden />
              Buscar
            </button>
            <a href={url(page, kind, selected)} className={button}>
              <RefreshCwIcon className="size-4" aria-hidden />
              Actualizar
            </a>
            {(q || kind) && (
              <Link href={path} className={button}>
                Limpiar
              </Link>
            )}
          </form>
          <nav aria-label="Filtrar actividad" className="flex flex-wrap gap-1">
            {filters.map(([key, label]) => (
              <Link
                key={key}
                aria-current={kind === key ? 'page' : undefined}
                className={cn(
                  'rounded-lg px-3 py-2 text-sm font-medium',
                  kind === key
                    ? 'bg-primary/10 text-primary'
                    : 'text-muted-foreground hover:bg-muted',
                )}
                href={url(1, key)}
              >
                {key === 'api' ? `${label} a ${shortName}` : label}
              </Link>
            ))}
          </nav>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
            <span>
              <strong className="text-foreground">{total}</strong>{' '}
              {total === 1 ? 'registro' : 'registros'}
            </span>
            <span>
              {webhooks} {webhooks === 1 ? 'notificación' : 'notificaciones'}
            </span>
            <span className={errors ? 'text-destructive' : undefined}>
              {errors} {errors === 1 ? 'error' : 'errores'} HTTP o de red
            </span>
          </div>
        </div>
      </SectionCard>
      {detail && (
        <SectionCard
          title={inbound ? 'Notificación entrante' : `Solicitud a ${portal}`}
          icon={inbound ? ArrowDownLeftIcon : ArrowUpRightIcon}
        >
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Status value={detail.status} />
              <code className="break-all">
                {detail.method} {detail.path}
              </code>
              <span className="text-muted-foreground">
                {date.format(detail.occurredAt)} · {detail.durationMs} ms
              </span>
              <Link className={cn(button, 'ml-auto')} href={url(page, kind)}>
                Cerrar
              </Link>
            </div>
            {detail.requestId && (
              <p className="break-all font-mono text-xs text-muted-foreground">
                x-request-id · {detail.requestId}
              </p>
            )}
            <div className="grid min-w-0 gap-4 lg:grid-cols-2">
              <Payload
                label={inbound ? `Recibido de ${portal}` : 'Enviado por Norde'}
                body={detail.request}
              />
              <Payload
                label={inbound ? 'Respuesta de Norde' : `Respuesta de ${portal}`}
                body={detail.response}
              />
            </div>
          </div>
        </SectionCard>
      )}
      {selected && !detail && (
        <p role="status">Este registro ya no está disponible con esos filtros.</p>
      )}
      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="hidden grid-cols-[9rem_6rem_minmax(0,1fr)_6rem_6rem_1rem] gap-3 border-b bg-muted/50 px-4 py-3 text-xs font-medium text-muted-foreground md:grid">
          <span>Fecha y hora</span>
          <span>Método</span>
          <span>Ruta y referencias</span>
          <span>HTTP</span>
          <span>Duración</span>
          <span />
        </div>
        {!rows.length && (
          <p className="p-10 text-center text-sm text-muted-foreground">
            {total
              ? 'Esta página no tiene registros.'
              : q || kind
                ? 'No hay actividad con estos filtros.'
                : `La actividad aparecerá cuando Norde se comunique con ${portal}.`}
          </p>
        )}
        {rows.map((row) => (
          <Link
            key={row.id}
            prefetch={false}
            href={url(page, kind, row.id)}
            aria-current={row.id === selected ? 'true' : undefined}
            className={cn(
              'grid grid-cols-2 items-center gap-3 border-b px-4 py-3 text-sm hover:bg-muted/60 md:grid-cols-[9rem_6rem_minmax(0,1fr)_6rem_6rem_1rem]',
              row.id === selected && 'bg-primary/5 ring-1 ring-inset ring-primary/30',
            )}
          >
            <time className="text-xs tabular-nums" dateTime={row.occurredAt.toISOString()}>
              {date.format(row.occurredAt)}
            </time>
            <span className="flex items-center gap-1 font-mono text-xs font-semibold">
              {row.direction === 'webhook' ? (
                <ArrowDownLeftIcon aria-label="Entrante" className="size-4 text-sky-600" />
              ) : (
                <ArrowUpRightIcon aria-label="Saliente" className="size-4 text-muted-foreground" />
              )}
              {row.method}
            </span>
            <span className="col-span-2 min-w-0 md:col-span-1">
              <span className="block truncate font-mono text-xs">{row.path}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {row.references || row.requestId}
              </span>
            </span>
            <span>
              <Status value={row.status} />
            </span>
            <span className="text-xs tabular-nums text-muted-foreground">{row.durationMs} ms</span>
            <ChevronRightIcon
              className="hidden size-4 text-muted-foreground md:block"
              aria-hidden
            />
          </Link>
        ))}
        <div className="flex items-center justify-end gap-3 p-3 text-sm">
          {page > 1 && (
            <Link className={button} href={url(page - 1, kind)}>
              Anterior
            </Link>
          )}
          <span>
            Página {page} de {Math.max(1, Math.ceil(total / pageSize))}
          </span>
          {page * pageSize < total && (
            <Link className={button} href={url(page + 1, kind)}>
              Siguiente
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
