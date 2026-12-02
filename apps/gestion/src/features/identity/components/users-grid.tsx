'use client';

import type { UserListItem, UserStatusValue } from '@norde/core/identity/contracts';
import { Badge } from '@norde/ui/components/badge';
import { Button } from '@norde/ui/components/button';
import type { DataTableColumn } from '@norde/ui/components/data-table';
import { Input } from '@norde/ui/components/input';
import { RowAction, RowActions } from '@norde/ui/components/row-actions';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@norde/ui/components/select';
import { toast } from '@norde/ui/components/sonner';
import {
  ArrowRightLeftIcon,
  CloudDownloadIcon,
  KeyRoundIcon,
  Loader2Icon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  ShieldIcon,
  ShieldOffIcon,
  UserCheckIcon,
  UserXIcon,
} from 'lucide-react';
import { useEffect, useMemo, useState, useTransition } from 'react';

import { runAction } from '../../../lib/action-result';

import { formatDateTime } from '../../../lib/format';
import type { PanelData } from '../../../lib/panel-params';
import { usePanel } from '../../shared/components/entity-sheet';
import { ServerDataTable, useListNavigation } from '../../shared/components/server-data-table';
import type { CatalogGroup } from './permission-picker';
import type { RoleOption } from './role-checkboxes';
import { startTokkoUsersImportAction } from '../actions';

import {
  ReassignPortfolioDialog,
  ResetPasswordDialog,
  ResetTwoFactorDialog,
  UserStatusDialog,
} from './user-action-dialogs';
import { UserSheet, type UserSheetData } from './user-sheet';

/** Qué puede hacer quien mira la grilla: solo para no mostrar botones que van a fallar. */
export interface UserPermissions {
  readonly create: boolean;
  readonly update: boolean;
  readonly suspend: boolean;
  readonly resetPassword: boolean;
  /** Dar o quitar permisos propios. */
  readonly permissions: boolean;
  /** Pasar la cartera de un usuario a otro (#248). */
  readonly reassignPortfolio: boolean;
  /** Copiar los usuarios de Tokko: con `create` y la API key de Tokko configurada (#17). */
  readonly tokkoImport: boolean;
}

export interface UsersGridProps {
  readonly rows: readonly UserListItem[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly sort: { readonly field: string; readonly direction: 'asc' | 'desc' };
  readonly status: UserStatusValue;
  readonly text: string;
  readonly roles: readonly RoleOption[];
  readonly permissions: UserPermissions;
  /** El usuario de la sesión: no se puede suspender a sí mismo. */
  readonly currentUserId: string;
  /** El usuario del panel de edición, si está abierto. */
  readonly detail: PanelData<UserSheetData> | undefined;
  /** Catálogo de permisos, para la pestaña "Permisos propios". */
  readonly catalog: readonly CatalogGroup[];
}

const STATUS_LABELS: Record<UserStatusValue, string> = {
  active: 'Activos',
  suspended: 'Suspendidos',
};

function UsersToolbar({
  text,
  status,
}: {
  readonly text: string;
  readonly status: UserStatusValue;
}) {
  const { setParams } = useListNavigation();
  const [search, setSearch] = useState(text);

  // Debounce de 300 ms: no se navega con cada tecla.
  useEffect(() => {
    if (search.trim() === text) return;
    const timer = setTimeout(() => {
      setParams({ q: search.trim() });
    }, 300);
    return () => {
      clearTimeout(timer);
    };
  }, [search, text, setParams]);

  return (
    <>
      <div className="relative w-full sm:max-w-[280px]">
        <SearchIcon className="absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="pl-8"
          placeholder="Buscar por nombre o email"
          aria-label="Buscar por nombre o email"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
          }}
        />
      </div>
      <Select
        value={status}
        onValueChange={(next) => {
          // Activos es el valor por defecto: no hace falta en la URL.
          setParams({ status: next === 'active' ? undefined : next });
        }}
      >
        <SelectTrigger className="w-full sm:w-[160px]" aria-label="Estado">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(['active', 'suspended'] as const).map((value) => (
            <SelectItem key={value} value={value}>
              {STATUS_LABELS[value]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </>
  );
}

function getRowId(user: UserListItem): string {
  return user.id;
}

export function UsersGrid({
  rows,
  total,
  page,
  pageSize,
  sort,
  status,
  text,
  roles,
  permissions,
  currentUserId,
  detail,
  catalog,
}: UsersGridProps) {
  const navigation = usePanel();
  const { openEdit, openNew } = navigation;
  const [importing, startImport] = useTransition();
  const [changingStatus, setChangingStatus] = useState<UserListItem | undefined>();

  function importFromTokko() {
    startImport(async () => {
      const message = await runAction(startTokkoUsersImportAction);
      if (message !== undefined) {
        toast.error(message);
        return;
      }
      toast.success(
        'Se están trayendo los usuarios de Tokko: aparecen acá en unos minutos y el avance se ve en la campana de arriba. Los que ya no están en Tokko quedan suspendidos.',
      );
    });
  }
  const [resetting, setResetting] = useState<UserListItem | undefined>();
  const [resettingTwoFactor, setResettingTwoFactor] = useState<UserListItem | undefined>();
  const [reassigning, setReassigning] = useState<UserListItem | undefined>();

  const columns = useMemo((): readonly DataTableColumn<UserListItem>[] => {
    const actions: DataTableColumn<UserListItem> = {
      id: 'actions',
      header: 'Acciones',
      hideHeader: true,
      className: 'w-[180px] text-right',
      cell: (user) => (
        <RowActions>
          {permissions.update && (
            <RowAction
              icon={PencilIcon}
              label="Editar"
              onClick={() => {
                openEdit(user.id);
              }}
            />
          )}
          {permissions.permissions && (
            <RowAction
              icon={ShieldIcon}
              label="Permisos propios"
              {...(user.id === currentUserId
                ? { disabledReason: 'No podés cambiar tus propios permisos' }
                : {})}
              onClick={() => {
                openEdit(user.id, 'permissions');
              }}
            />
          )}
          {permissions.resetPassword && (
            <RowAction
              icon={KeyRoundIcon}
              label="Blanquear contraseña"
              onClick={() => {
                setResetting(user);
              }}
            />
          )}
          {permissions.resetPassword && user.twoFactorEnabled && (
            <RowAction
              icon={ShieldOffIcon}
              label="Quitar verificación en dos pasos"
              onClick={() => {
                setResettingTwoFactor(user);
              }}
            />
          )}
          {permissions.reassignPortfolio && (
            <RowAction
              icon={ArrowRightLeftIcon}
              label="Reasignar cartera"
              onClick={() => {
                setReassigning(user);
              }}
            />
          )}
          {permissions.suspend &&
            (user.status === 'active' ? (
              <RowAction
                icon={UserXIcon}
                label="Suspender"
                destructive
                {...(user.id === currentUserId
                  ? { disabledReason: 'No podés suspenderte a vos mismo' }
                  : {})}
                onClick={() => {
                  setChangingStatus(user);
                }}
              />
            ) : (
              <RowAction
                icon={UserCheckIcon}
                label="Reactivar"
                onClick={() => {
                  setChangingStatus(user);
                }}
              />
            ))}
        </RowActions>
      ),
    };

    return [
      {
        id: 'name',
        header: 'Nombre',
        sortable: true,
        className: 'font-medium',
        cell: (user) => (
          <div className="flex flex-col gap-1">
            <span>{user.name}</span>
            {user.defaultAssignee && (
              <Badge variant="secondary" className="w-fit">
                Asesor por defecto
              </Badge>
            )}
            {/* En mobile el email va debajo del nombre. */}
            <span className="text-xs font-normal text-muted-foreground md:hidden">
              {user.email}
            </span>
            {user.mustChangePassword && (
              <Badge variant="warning" className="md:hidden">
                Contraseña temporal
              </Badge>
            )}
          </div>
        ),
      },
      {
        id: 'email',
        header: 'Email',
        sortable: true,
        showFrom: 'md',
        className: 'text-muted-foreground',
        cell: (user) => user.email,
      },
      {
        id: 'branch',
        header: 'Sucursal',
        showFrom: 'xl',
        className: 'text-muted-foreground',
        cell: (user) => user.branch?.name ?? '',
      },
      {
        id: 'roles',
        header: 'Roles',
        showFrom: 'lg',
        cell: (user) => (
          <div className="flex flex-wrap gap-1">
            {user.roles.map((role) => (
              <Badge key={role.id} variant="secondary">
                {role.name}
              </Badge>
            ))}
          </div>
        ),
      },
      {
        id: 'lastLoginAt',
        header: 'Último ingreso',
        sortable: true,
        showFrom: 'md',
        className: 'w-[180px] text-muted-foreground tabular-nums',
        cell: (user) =>
          user.mustChangePassword ? (
            <Badge variant="warning">Contraseña temporal</Badge>
          ) : (
            formatDateTime(user.lastLoginAt)
          ),
      },
      actions,
    ];
  }, [permissions, currentUserId, openEdit]);

  const hasFilters = text !== '';

  return (
    <>
      <ServerDataTable
        label="Usuarios"
        columns={columns}
        rows={rows}
        total={total}
        page={page}
        pageSize={pageSize}
        sort={sort}
        getRowId={getRowId}
        toolbar={
          <>
            <UsersToolbar text={text} status={status} />
            <div className="flex w-full flex-col gap-2 sm:ml-auto sm:w-auto sm:flex-row">
              {permissions.tokkoImport && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={importing}
                  onClick={importFromTokko}
                >
                  {importing ? (
                    <Loader2Icon className="h-4 w-4 animate-spin" />
                  ) : (
                    <CloudDownloadIcon className="h-4 w-4" />
                  )}
                  Traer usuarios de Tokko
                </Button>
              )}
              {permissions.create && (
                <Button type="button" onClick={openNew}>
                  <PlusIcon className="h-4 w-4" />
                  Nuevo usuario
                </Button>
              )}
            </div>
          </>
        }
        empty={
          hasFilters
            ? 'No hay usuarios que coincidan con la búsqueda.'
            : status === 'suspended'
              ? 'No hay usuarios suspendidos.'
              : 'Todavía no hay usuarios.'
        }
      />
      <UserSheet
        navigation={navigation}
        detail={detail}
        roles={roles}
        catalog={catalog}
        access={{
          update: permissions.update,
          permissions: permissions.permissions,
          currentUserId,
        }}
      />
      <UserStatusDialog
        user={changingStatus}
        onOpenChange={(open) => {
          if (!open) setChangingStatus(undefined);
        }}
      />
      <ResetPasswordDialog
        user={resetting}
        onOpenChange={(open) => {
          if (!open) setResetting(undefined);
        }}
      />
      <ResetTwoFactorDialog
        user={resettingTwoFactor}
        onOpenChange={(open) => {
          if (!open) setResettingTwoFactor(undefined);
        }}
      />
      <ReassignPortfolioDialog
        user={reassigning}
        onOpenChange={(open) => {
          if (!open) setReassigning(undefined);
        }}
      />
    </>
  );
}
