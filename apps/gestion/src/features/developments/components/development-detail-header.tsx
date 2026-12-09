'use client';

import {
  DEVELOPMENT_STATUS_VALUES,
  type DevelopmentDetail,
} from '@norde/core/properties/contracts';
import { Button } from '@norde/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@norde/ui/components/dropdown-menu';
import { toast } from '@norde/ui/components/sonner';
import { StatusPill } from '@norde/ui/components/status-pill';
import {
  ArchiveRestoreIcon,
  ChevronDownIcon,
  LandmarkIcon,
  Loader2Icon,
  MoreHorizontalIcon,
  StarIcon,
  StarOffIcon,
  TagsIcon,
  Trash2Icon,
} from 'lucide-react';
import { useState, useTransition } from 'react';

import { runAction, type ActionResult } from '../../../lib/action-result';
import {
  ConfirmActionDialog,
  type ConfirmActionCopy,
} from '../../shared/components/confirm-action-dialog';
import { TagList, TagsDialog } from '../../shared/components/tags-dialog';
import { loadTagOptions } from '../../properties/actions';
import { PropertyPhoto } from '../../properties/components/property-photo';
import {
  changeDevelopmentStatusAction,
  changeDevelopmentTagsAction,
  deleteDevelopmentAction,
  restoreDevelopmentAction,
  setDevelopmentFeaturedAction,
} from '../actions';
import {
  CONSTRUCTION_STATUS_LABELS,
  DEVELOPMENT_STATUS_DISPLAY,
  DEVELOPMENT_TYPE_LABELS,
} from '../labels';
import { DevelopmentFavoriteToggle } from './development-favorite-toggle';

export interface DevelopmentDetailPermissions {
  /** Editar la ficha: el caso de uso vuelve a decidirlo (propios, de su sucursal o todos). */
  readonly edit: boolean;
  readonly delete: boolean;
  /** Sumar unidades: crear propiedades y editar el emprendimiento. */
  readonly addUnits: boolean;
  /** Destacarlo en la web: pide editar todos los emprendimientos (saca al destacado anterior). */
  readonly feature: boolean;
  readonly history: boolean;
}

/**
 * Cabecera de la ficha: la foto del listado, estado (con su cambio), tipo, código, ubicación, etiquetas y el menú de
 * acciones (etiquetas y papelera).
 */
export function DevelopmentDetailHeader({
  detail,
  permissions,
  favorite,
}: {
  readonly detail: DevelopmentDetail;
  readonly permissions: DevelopmentDetailPermissions;
  readonly favorite: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [confirm, setConfirm] = useState<
    { readonly copy: ConfirmActionCopy; readonly run: () => Promise<ActionResult> } | undefined
  >();
  const [tagging, setTagging] = useState(false);
  const status = DEVELOPMENT_STATUS_DISPLAY[detail.status];
  const inTrash = detail.deletedAt !== undefined;
  // Solo se destaca uno que se comercializa; uno ya destacado siempre se puede quitar.
  const canFeature = permissions.feature && (detail.featured || detail.status === 'marketing');
  const place = detail.locationPath
    .map((level) => level.name)
    .slice(1)
    .join(' › ');
  const subtitle = [
    detail.developmentType === undefined
      ? undefined
      : DEVELOPMENT_TYPE_LABELS[detail.developmentType],
    detail.code,
    place === '' ? undefined : place,
  ].filter((part) => part !== undefined);

  return (
    <>
      <div
        data-tour="development-header"
        className="flex flex-col gap-4 rounded-2xl bg-linear-to-br from-entity-header-from to-entity-header-to p-4 text-white sm:flex-row sm:items-center sm:p-5"
      >
        <div className="h-24 w-full shrink-0 overflow-hidden rounded-xl bg-primary-500 sm:h-20 sm:w-28">
          <PropertyPhoto
            propertyId={detail.id}
            owner="development"
            cover={detail.cover}
            className="h-full w-full object-cover"
            fallback={
              <div className="flex h-full items-center justify-center">
                <LandmarkIcon className="h-8 w-8" aria-hidden />
              </div>
            }
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone={status.tone}>{status.label}</StatusPill>
            {detail.constructionStatus !== undefined && (
              <StatusPill tone="amber">
                {CONSTRUCTION_STATUS_LABELS[detail.constructionStatus]}
              </StatusPill>
            )}
            {inTrash && <StatusPill tone="red">En la papelera</StatusPill>}
            {detail.featured && <StatusPill tone="amber">Destacado en la web</StatusPill>}
          </div>
          <h1 className="mt-1 text-lg font-extrabold break-words !text-white" title={detail.name}>
            {detail.name}
          </h1>
          <p className="mt-0.5 text-sm leading-normal text-entity-header-muted">
            {subtitle.join(' · ')}
          </p>
          <p className="text-sm leading-normal text-entity-header-muted">
            {detail.publishAddress} ({detail.privateAddress})
          </p>
        </div>
        <div className="flex flex-col gap-3 sm:items-end sm:self-start">
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            <div className="rounded-lg bg-white/10 p-1">
              <DevelopmentFavoriteToggle developmentId={detail.id} favorite={favorite} />
            </div>
            {permissions.edit && !inTrash && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    data-tour="development-status"
                    size="sm"
                    variant="outline"
                    className="text-foreground dark:bg-card"
                    disabled={pending}
                  >
                    {pending && <Loader2Icon className="h-4 w-4 animate-spin" />}
                    Cambiar estado
                    <ChevronDownIcon className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {DEVELOPMENT_STATUS_VALUES.filter((value) => value !== detail.status).map(
                    (value) => (
                      <DropdownMenuItem
                        key={value}
                        onSelect={() => {
                          startTransition(async () => {
                            const error = await runAction(() =>
                              changeDevelopmentStatusAction({
                                developmentId: detail.id,
                                status: value,
                              }),
                            );
                            if (error === undefined) {
                              toast.success(
                                `Ahora está ${DEVELOPMENT_STATUS_DISPLAY[value].label.toLowerCase()}.`,
                              );
                            } else {
                              toast.error(error);
                            }
                          });
                        }}
                      >
                        {DEVELOPMENT_STATUS_DISPLAY[value].label}
                      </DropdownMenuItem>
                    ),
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {permissions.delete && inTrash && (
              <Button
                size="sm"
                variant="outline"
                className="text-foreground dark:bg-card"
                onClick={() => {
                  setConfirm({
                    copy: {
                      title: 'Restaurar emprendimiento',
                      description: `${detail.name} vuelve al listado.`,
                      confirm: 'Restaurar',
                      done: 'Emprendimiento restaurado',
                    },
                    run: () => restoreDevelopmentAction({ developmentId: detail.id }),
                  });
                }}
              >
                <ArchiveRestoreIcon className="h-4 w-4" />
                Restaurar
              </Button>
            )}
            {!inTrash && (permissions.edit || permissions.delete || canFeature) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    data-tour="development-more"
                    size="sm"
                    variant="outline"
                    className="text-foreground dark:bg-card"
                    aria-label="Más acciones"
                  >
                    <MoreHorizontalIcon className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  {permissions.edit && (
                    <DropdownMenuItem
                      onSelect={() => {
                        setTagging(true);
                      }}
                    >
                      <TagsIcon className="h-4 w-4" />
                      Gestionar etiquetas
                    </DropdownMenuItem>
                  )}
                  {canFeature && (
                    <DropdownMenuItem
                      onSelect={() => {
                        setConfirm(
                          detail.featured
                            ? {
                                copy: {
                                  title: 'Quitar de destacado',
                                  description: `${detail.name} deja de aparecer en la ventana de bienvenida de la web.`,
                                  confirm: 'Quitar',
                                  done: 'Ya no está destacado en la web',
                                },
                                run: () =>
                                  setDevelopmentFeaturedAction({
                                    developmentId: detail.id,
                                    featured: false,
                                  }),
                              }
                            : {
                                copy: {
                                  title: 'Destacar en la web',
                                  description: `${detail.name} va a aparecer en una ventana de bienvenida la primera vez que alguien entra a la web en cada visita. Hay uno solo: si había otro destacado, deja de estarlo.`,
                                  confirm: 'Destacar',
                                  done: 'Destacado en la web',
                                },
                                run: () =>
                                  setDevelopmentFeaturedAction({
                                    developmentId: detail.id,
                                    featured: true,
                                  }),
                              },
                        );
                      }}
                    >
                      {detail.featured ? (
                        <StarOffIcon className="h-4 w-4" />
                      ) : (
                        <StarIcon className="h-4 w-4" />
                      )}
                      {detail.featured ? 'Quitar de destacado' : 'Destacar en la web'}
                    </DropdownMenuItem>
                  )}
                  {(permissions.edit || canFeature) && permissions.delete && (
                    <DropdownMenuSeparator />
                  )}
                  {permissions.delete && (
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() => {
                        setConfirm({
                          copy: {
                            title: 'Borrar emprendimiento',
                            description: `${detail.name} va a la papelera; desde ahí lo podés restaurar. Si tiene unidades activas, primero hay que borrarlas.`,
                            confirm: 'Borrar',
                            done: 'Emprendimiento enviado a la papelera',
                            destructive: true,
                          },
                          run: () => deleteDevelopmentAction({ developmentId: detail.id }),
                        });
                      }}
                    >
                      <Trash2Icon className="h-4 w-4" />
                      Borrar
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
          <TagList tags={detail.tags} onDark className="sm:justify-end" />
        </div>
      </div>
      {tagging && (
        <TagsDialog
          subject={detail.name}
          tags={detail.tags}
          loadPage={loadTagOptions}
          save={(tagIds) => changeDevelopmentTagsAction({ developmentId: detail.id, tagIds })}
          open={tagging}
          onOpenChange={setTagging}
        />
      )}
      <ConfirmActionDialog
        copy={confirm?.copy}
        run={confirm?.run ?? (() => Promise.resolve({ ok: true }))}
        onOpenChange={(open) => {
          if (!open) setConfirm(undefined);
        }}
      />
    </>
  );
}
