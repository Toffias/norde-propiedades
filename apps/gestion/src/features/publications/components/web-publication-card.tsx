'use client';

import { Button } from '@norde/ui/components/button';
import { SectionCard } from '@norde/ui/components/section-card';
import { toast } from '@norde/ui/components/sonner';
import { StatusPill } from '@norde/ui/components/status-pill';
import { Switch } from '@norde/ui/components/switch';
import { ExternalLinkIcon, GlobeIcon, Loader2Icon } from 'lucide-react';
import { useId, useState, useTransition, type ReactNode } from 'react';

import { runAction, type ActionResult } from '../../../lib/action-result';
import {
  changeDevelopmentStatusAction,
  setDevelopmentFeaturedAction,
} from '../../developments/actions';
import { updatePropertyPublicationAction } from '../../properties/detail-actions';
import {
  ConfirmActionDialog,
  type ConfirmActionCopy,
} from '../../shared/components/confirm-action-dialog';

const TITLE = 'Sitio web de Norde';

/** La ficha pública en el sitio, o `undefined` si no está configurada la URL del sitio. */
function publicUrl(
  siteUrl: string | undefined,
  section: 'propiedades' | 'emprendimientos',
  slug: string,
): string | undefined {
  if (siteUrl === undefined) return undefined;
  return `${siteUrl.replace(/\/+$/, '')}/${section}/${encodeURIComponent(slug)}`;
}

/**
 * La tarjeta "Sitio web" de la pestaña Difusión de una propiedad: si se muestra en la web, el
 * interruptor para publicarla o sacarla y el link a su ficha pública.
 */
export function PropertyWebCard({
  propertyId,
  slug,
  siteUrl,
  publishedOnWeb,
  isPubliclyListed,
  canPublish,
}: {
  readonly propertyId: string;
  readonly slug: string;
  readonly siteUrl: string | undefined;
  /** El interruptor "Publicar en web" de la ficha. */
  readonly publishedOnWeb: boolean;
  /** Si la web la muestra ahora: publicada y disponible. */
  readonly isPubliclyListed: boolean;
  readonly canPublish: boolean;
}) {
  const [pending, startTransition] = useTransition();

  function toggle(checked: boolean) {
    startTransition(async () => {
      const error = await runAction(() =>
        updatePropertyPublicationAction({ propertyId, publishedOnWeb: checked }),
      );
      if (error === undefined) {
        toast.success(checked ? 'Publicada en la web.' : 'Ya no se muestra en la web.');
      } else {
        toast.error(error);
      }
    });
  }

  return (
    <WebCard
      shown={isPubliclyListed}
      url={isPubliclyListed ? publicUrl(siteUrl, 'propiedades', slug) : undefined}
      note={
        publishedOnWeb && !isPubliclyListed
          ? 'La web la muestra solo mientras esté disponible.'
          : undefined
      }
    >
      <ToggleRow
        label="Mostrar en la web"
        description="La propiedad aparece en el buscador y tiene su ficha pública."
        checked={publishedOnWeb}
        disabled={!canPublish || pending}
        pending={pending}
        onCheckedChange={toggle}
      />
    </WebCard>
  );
}

/**
 * La tarjeta "Sitio web" de la pestaña Difusión de un emprendimiento: la web lo muestra mientras
 * está "Comercializando". El interruptor cambia ese estado (que también pausa o reactiva sus
 * avisos en los portales), y el de destacado lo pone en la ventana de bienvenida de la web.
 */
export function DevelopmentWebCard({
  developmentId,
  name,
  slug,
  siteUrl,
  isMarketing,
  featured,
  canEdit,
  canFeature,
}: {
  readonly developmentId: string;
  readonly name: string;
  readonly slug: string;
  readonly siteUrl: string | undefined;
  /** "Comercializando" y fuera de la papelera: lo que publica la web. */
  readonly isMarketing: boolean;
  readonly featured: boolean;
  readonly canEdit: boolean;
  /** Destacar saca al destacado anterior: pide editar todos los emprendimientos. */
  readonly canFeature: boolean;
}) {
  const [confirm, setConfirm] = useState<
    { readonly copy: ConfirmActionCopy; readonly run: () => Promise<ActionResult> } | undefined
  >();

  function toggleShown(checked: boolean) {
    setConfirm(
      checked
        ? {
            copy: {
              title: 'Mostrar en la web',
              description: `${name} pasa a "Comercializando": aparece en la web y sus avisos en los portales se pueden publicar.`,
              confirm: 'Mostrar',
              done: 'Ahora está comercializando.',
            },
            run: () => changeDevelopmentStatusAction({ developmentId, status: 'marketing' }),
          }
        : {
            copy: {
              title: 'Sacar de la web',
              description: `${name} pasa a "Cargando información": deja de aparecer en la web${featured ? ' y en la ventana de bienvenida' : ''}, y sus avisos en los portales quedan en pausa.`,
              confirm: 'Sacar de la web',
              done: 'Ahora está cargando información.',
            },
            run: () => changeDevelopmentStatusAction({ developmentId, status: 'loading' }),
          },
    );
  }

  function toggleFeatured(checked: boolean) {
    setConfirm(
      checked
        ? {
            copy: {
              title: 'Destacar en la web',
              description: `${name} va a aparecer en una ventana de bienvenida la primera vez que alguien entra a la web en cada visita. Hay uno solo: si había otro destacado, deja de estarlo.`,
              confirm: 'Destacar',
              done: 'Destacado en la web',
            },
            run: () => setDevelopmentFeaturedAction({ developmentId, featured: true }),
          }
        : {
            copy: {
              title: 'Quitar de destacado',
              description: `${name} deja de aparecer en la ventana de bienvenida de la web.`,
              confirm: 'Quitar',
              done: 'Ya no está destacado en la web',
            },
            run: () => setDevelopmentFeaturedAction({ developmentId, featured: false }),
          },
    );
  }

  return (
    <>
      <WebCard
        shown={isMarketing}
        featured={featured}
        url={isMarketing ? publicUrl(siteUrl, 'emprendimientos', slug) : undefined}
      >
        <ToggleRow
          label="Mostrar en la web"
          description='La web muestra los emprendimientos en estado "Comercializando".'
          checked={isMarketing}
          disabled={!canEdit}
          onCheckedChange={toggleShown}
        />
        <ToggleRow
          label="Destacar en la web"
          description={
            isMarketing || featured
              ? 'Aparece en la ventana de bienvenida de la web. Hay uno solo destacado.'
              : 'Solo se destaca un emprendimiento que se muestra en la web.'
          }
          checked={featured}
          // Solo se destaca uno que se comercializa; uno ya destacado siempre se puede quitar.
          disabled={!canFeature || (!featured && !isMarketing)}
          onCheckedChange={toggleFeatured}
        />
      </WebCard>
      <ConfirmActionDialog
        copy={confirm?.copy}
        run={confirm?.run ?? noop}
        onOpenChange={(open) => {
          if (!open) setConfirm(undefined);
        }}
      />
    </>
  );
}

function noop(): Promise<ActionResult> {
  return Promise.resolve({ ok: true });
}

function WebCard({
  shown,
  featured = false,
  url,
  note,
  children,
}: {
  readonly shown: boolean;
  readonly featured?: boolean;
  /** La ficha pública; sin ella (no se muestra o falta la URL del sitio) no hay botón. */
  readonly url: string | undefined;
  readonly note?: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <SectionCard
      title={TITLE}
      icon={GlobeIcon}
      action={
        url === undefined ? undefined : (
          <Button asChild size="sm" variant="outline">
            <a href={url} target="_blank" rel="noopener noreferrer">
              <ExternalLinkIcon className="h-4 w-4" />
              Ver publicación
            </a>
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {shown ? (
            <StatusPill tone="green">En la web</StatusPill>
          ) : (
            <StatusPill tone="gray">No se muestra en la web</StatusPill>
          )}
          {featured && <StatusPill tone="amber">Destacado</StatusPill>}
        </div>
        <div className="flex flex-col divide-y divide-border">{children}</div>
        {note !== undefined && <p className="text-xs text-muted-foreground">{note}</p>}
      </div>
    </SectionCard>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  disabled,
  pending = false,
  onCheckedChange,
}: {
  readonly label: string;
  readonly description: string;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly pending?: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {pending && <Loader2Icon className="h-4 w-4 animate-spin text-muted-foreground" />}
        <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onCheckedChange} />
      </div>
    </div>
  );
}
