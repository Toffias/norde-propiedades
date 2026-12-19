// Contracts del módulo identity (`@norde/core/identity/contracts`): importables desde el cliente.
// Los valores de los enums replican los del dominio (un test verifica que coincidan).

import { z } from 'zod';

import { pageQuerySchema } from '../../shared/contracts';

export const USER_STATUS_VALUES = ['active', 'suspended'] as const;
export type UserStatusValue = (typeof USER_STATUS_VALUES)[number];

/** Lo mismo que exige Better Auth (`minPasswordLength`). */
export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 128;
/** Un usuario tiene pocos roles; el tope evita inputs abusivos. */
export const MAX_ROLES_PER_USER = 20;

const PasswordSchema = z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH);
/** Primero normaliza y después valida: `z.email()` rechaza los espacios antes de recortarlos. */
const EmailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

export const SignInInputSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
});

export type SignInInput = z.input<typeof SignInInputSchema>;

const UserProfileFields = {
  name: z.string().trim().min(1).max(120),
  email: EmailSchema,
  phone: z.string().trim().min(1).max(40).optional(),
  /** Sucursal donde trabaja: todo usuario está en una. */
  branchId: z.uuid(),
  roleIds: z.array(z.uuid()).min(1).max(MAX_ROLES_PER_USER),
};

export const CreateUserInputSchema = z.object({
  ...UserProfileFields,
  /** Se la pasa el administrador; el usuario la cambia en su primer ingreso. */
  temporaryPassword: PasswordSchema,
});
export type CreateUserInput = z.input<typeof CreateUserInputSchema>;

export const UpdateUserInputSchema = z.object({
  userId: z.uuid(),
  ...UserProfileFields,
  /** Asesor por defecto de las asignaciones automáticas (#208). Sin valor, no cambia. */
  defaultAssignee: z.boolean().optional(),
});
export type UpdateUserInput = z.input<typeof UpdateUserInputSchema>;

export const UserIdInputSchema = z.object({ userId: z.uuid() });
export type UserIdInput = z.input<typeof UserIdInputSchema>;

/** Pasarle a otro usuario todo lo que tiene a cargo (#248). */
export const ReassignUserPortfolioInputSchema = z.object({
  fromUserId: z.uuid(),
  toUserId: z.uuid(),
});
export type ReassignUserPortfolioInput = z.input<typeof ReassignUserPortfolioInputSchema>;

export const PORTFOLIO_PART_VALUES = ['clients', 'properties'] as const;
export const PORTFOLIO_REASSIGNMENT_FAILURE_VALUES = [
  'target_unavailable',
  'requester_unavailable',
] as const;

/** Lo que avisa cada módulo al terminar su parte de una reasignación de cartera. */
export const RecordPortfolioPartInputSchema = z.object({
  reassignmentId: z.uuid(),
  part: z.enum(PORTFOLIO_PART_VALUES),
  moved: z.record(z.string().max(40), z.int().min(0)),
  skipped: z.int().min(0),
  failure: z.enum(PORTFOLIO_REASSIGNMENT_FAILURE_VALUES).optional(),
});
export type RecordPortfolioPartInput = z.input<typeof RecordPortfolioPartInputSchema>;

export const ResetUserPasswordInputSchema = z.object({
  userId: z.uuid(),
  temporaryPassword: PasswordSchema,
});
export type ResetUserPasswordInput = z.input<typeof ResetUserPasswordInputSchema>;

export const ChangeOwnPasswordInputSchema = z.object({
  currentPassword: z.string().min(1).max(MAX_PASSWORD_LENGTH),
  newPassword: PasswordSchema,
});
export type ChangeOwnPasswordInput = z.input<typeof ChangeOwnPasswordInputSchema>;

/**
 * Código de la verificación en dos pasos (#113): los 6 dígitos de la app autenticadora o un código
 * de respaldo (`xxxxx-xxxxx`). Lo verifica Better Auth; esto valida el formulario.
 */
export const TwoFactorCodeInputSchema = z.object({ code: z.string().trim().min(6).max(32) });
export type TwoFactorCodeInput = z.input<typeof TwoFactorCodeInputSchema>;

/** Contraseña propia para confirmar un cambio de seguridad de la cuenta. */
export const ConfirmPasswordInputSchema = z.object({
  password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
});
export type ConfirmPasswordInput = z.input<typeof ConfirmPasswordInputSchema>;

export const USER_SORT_FIELDS = ['name', 'email', 'lastLoginAt', 'createdAt'] as const;
export type UserSortField = (typeof USER_SORT_FIELDS)[number];

export const ListUsersQuerySchema = pageQuerySchema({
  sortable: USER_SORT_FIELDS,
  defaultSort: { field: 'name', direction: 'asc' },
}).extend({
  status: z.enum(USER_STATUS_VALUES).default('active'),
  /** Nombre o email. */
  q: z.string().trim().min(1).max(100).optional(),
  /** Los de una sucursal (sus miembros). */
  branchId: z.uuid().optional(),
  /** Los de un equipo (sus miembros). */
  teamId: z.uuid().optional(),
});
export type ListUsersQuery = z.input<typeof ListUsersQuerySchema>;

export const ROLE_SORT_FIELDS = ['name'] as const;
export type RoleSortField = (typeof ROLE_SORT_FIELDS)[number];

/** `trash`: la papelera de roles borrados. */
export const ROLE_VIEW_VALUES = ['active', 'trash'] as const;
export type RoleViewValue = (typeof ROLE_VIEW_VALUES)[number];

export const ListRolesQuerySchema = pageQuerySchema({
  sortable: ROLE_SORT_FIELDS,
  defaultSort: { field: 'name', direction: 'asc' },
}).extend({
  q: z.string().trim().min(1).max(100).optional(),
  view: z.enum(ROLE_VIEW_VALUES).default('active'),
});
export type ListRolesQuery = z.input<typeof ListRolesQuerySchema>;

export const PERMISSION_EFFECT_VALUES = ['grant', 'deny'] as const;
export type PermissionEffectValue = (typeof PERMISSION_EFFECT_VALUES)[number];

/** El catálogo tiene un centenar de permisos: el tope solo frena inputs abusivos. */
export const MAX_PERMISSIONS = 300;
const PermissionSchema = z.string().trim().min(3).max(80);

const RoleFields = {
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(300).optional(),
  permissions: z.array(PermissionSchema).max(MAX_PERMISSIONS),
};

export const CreateRoleInputSchema = z.object(RoleFields);
export type CreateRoleInput = z.input<typeof CreateRoleInputSchema>;

export const UpdateRoleInputSchema = z.object({ roleId: z.uuid(), ...RoleFields });
export type UpdateRoleInput = z.input<typeof UpdateRoleInputSchema>;

export const RoleIdInputSchema = z.object({ roleId: z.uuid() });
export type RoleIdInput = z.input<typeof RoleIdInputSchema>;

export const SetUserPermissionsInputSchema = z.object({
  userId: z.uuid(),
  permissions: z
    .array(z.object({ permission: PermissionSchema, effect: z.enum(PERMISSION_EFFECT_VALUES) }))
    .max(MAX_PERMISSIONS),
});
export type SetUserPermissionsInput = z.input<typeof SetUserPermissionsInputSchema>;

/** Rol completo, para el editor: sus permisos están acotados por el catálogo. */
export interface RoleDetail {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly description: string | undefined;
  readonly isSystem: boolean;
  readonly permissions: readonly string[];
  readonly deletedAt: Date | undefined;
}

/** Permisos de un usuario: los que le dan sus roles y los propios (permitir o denegar). */
export interface UserPermissionsDetail {
  readonly userId: string;
  readonly name: string;
  readonly rolePermissions: readonly string[];
  /** Permisos del catálogo que le dan sus roles (también por un `recurso:*`). */
  readonly grantedByRoles: readonly string[];
  readonly ownPermissions: readonly {
    readonly permission: string;
    readonly effect: PermissionEffectValue;
  }[];
}

export interface RoleSummary {
  readonly key: string;
  readonly name: string;
}

export interface UserRole {
  readonly id: string;
  readonly key: string;
  readonly name: string;
}

/** Fila del listado de usuarios. */
export interface UserListItem {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly phone: string | undefined;
  readonly status: UserStatusValue;
  readonly branch: { readonly id: string; readonly name: string } | undefined;
  readonly roles: readonly UserRole[];
  readonly mustChangePassword: boolean;
  /** Tiene activa la verificación en dos pasos. */
  readonly twoFactorEnabled: boolean;
  /** Asesor por defecto de las asignaciones automáticas (#208): como mucho uno. */
  readonly defaultAssignee: boolean;
  readonly lastLoginAt: Date | undefined;
  readonly createdAt: Date;
}

/** Fila del listado de roles. */
export interface RoleListItem {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly description: string | undefined;
  readonly isSystem: boolean;
  /** Todos sus usuarios, también los suspendidos: el que impide borrarlo (`RoleInUse`). */
  readonly userCount: number;
  /** Sus usuarios activos: el que se muestra en el listado. */
  readonly activeUserCount: number;
  /** Solo en la papelera. */
  readonly deletedAt: Date | undefined;
}

/** `trash`: la papelera. Lo usan los listados de sucursales y equipos. */
export const TRASH_VIEW_VALUES = ['active', 'trash'] as const;
export type TrashViewValue = (typeof TRASH_VIEW_VALUES)[number];

const OptionalText = (max: number) => z.string().trim().min(1).max(max).optional();

/** Renglones del contacto en texto libre de los PDF: más no entran en la cabecera ni en la tarjeta. */
export const MAX_PDF_CONTACT_LINES = 6;

/** Lo que admite MercadoLibre en el horario de contacto de un aviso. */
export const MAX_CONTACT_SCHEDULE_LENGTH = 255;

const BranchFields = {
  name: z.string().trim().min(1).max(80),
  /** Logo para portales y PDF. Por ahora una URL (todavía no hay subida de archivos). */
  logoUrl: z
    .url({ protocol: /^https?$/ })
    .max(500)
    .optional(),
  address: OptionalText(200),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()).optional(),
  phone: OptionalText(40),
  /** Horario de atención, en texto libre: los portales lo muestran junto al contacto. */
  contactSchedule: OptionalText(MAX_CONTACT_SCHEDULE_LENGTH),
  /** Obligatorio: es el contacto que se publica en los portales y en las fichas. */
  whatsapp: z.string().trim().min(1).max(40),
  /**
   * Contacto en texto libre para los PDF: reemplaza al de Mi empresa y a los datos de arriba
   * (dirección, teléfonos, email). Hasta 6 renglones.
   */
  pdfContactText: z
    .string()
    .trim()
    .max(400)
    .refine((text) => text.split(/\r?\n/).length <= MAX_PDF_CONTACT_LINES, 'Usá hasta 6 renglones.')
    .optional()
    .transform((text) => (text === '' ? undefined : text)),
};

export const CreateBranchInputSchema = z.object(BranchFields);
export type CreateBranchInput = z.input<typeof CreateBranchInputSchema>;

export const UpdateBranchInputSchema = z.object({ branchId: z.uuid(), ...BranchFields });
export type UpdateBranchInput = z.input<typeof UpdateBranchInputSchema>;

export const BranchIdInputSchema = z.object({ branchId: z.uuid() });
export type BranchIdInput = z.input<typeof BranchIdInputSchema>;

const TeamFields = {
  name: z.string().trim().min(1).max(80),
  branchId: z.uuid().optional(),
};

export const CreateTeamInputSchema = z.object(TeamFields);
export type CreateTeamInput = z.input<typeof CreateTeamInputSchema>;

export const UpdateTeamInputSchema = z.object({ teamId: z.uuid(), ...TeamFields });
export type UpdateTeamInput = z.input<typeof UpdateTeamInputSchema>;

export const TeamIdInputSchema = z.object({ teamId: z.uuid() });
export type TeamIdInput = z.input<typeof TeamIdInputSchema>;

export const TeamMemberInputSchema = z.object({ teamId: z.uuid(), userId: z.uuid() });
export type TeamMemberInput = z.input<typeof TeamMemberInputSchema>;

export const ORGANIZATION_SORT_FIELDS = ['name'] as const;
export type OrganizationSortField = (typeof ORGANIZATION_SORT_FIELDS)[number];

export const ListBranchesQuerySchema = pageQuerySchema({
  sortable: ORGANIZATION_SORT_FIELDS,
  defaultSort: { field: 'name', direction: 'asc' },
}).extend({
  q: z.string().trim().min(1).max(100).optional(),
  view: z.enum(TRASH_VIEW_VALUES).default('active'),
});
export type ListBranchesQuery = z.input<typeof ListBranchesQuerySchema>;

export const ListTeamsQuerySchema = pageQuerySchema({
  sortable: ORGANIZATION_SORT_FIELDS,
  defaultSort: { field: 'name', direction: 'asc' },
}).extend({
  q: z.string().trim().min(1).max(100).optional(),
  view: z.enum(TRASH_VIEW_VALUES).default('active'),
  branchId: z.uuid().optional(),
});
export type ListTeamsQuery = z.input<typeof ListTeamsQuerySchema>;

export interface BranchListItem {
  readonly id: string;
  readonly name: string;
  readonly address: string | undefined;
  readonly isMain: boolean;
  /** Todos sus usuarios, también los suspendidos: el que impide borrarla (`BranchHasMembers`). */
  readonly userCount: number;
  /** Sus usuarios activos: el que se muestra en el listado. */
  readonly activeUserCount: number;
  readonly deletedAt: Date | undefined;
}

export interface BranchDetail {
  readonly id: string;
  readonly name: string;
  readonly logoUrl: string | undefined;
  readonly pdfContactText: string | undefined;
  readonly address: string | undefined;
  readonly email: string | undefined;
  readonly phone: string | undefined;
  readonly contactSchedule: string | undefined;
  readonly whatsapp: string;
  readonly isMain: boolean;
  readonly deletedAt: Date | undefined;
}

export interface TeamListItem {
  readonly id: string;
  readonly name: string;
  readonly branch: { readonly id: string; readonly name: string } | undefined;
  /** Sus miembros activos (sin los usuarios suspendidos). */
  readonly memberCount: number;
  readonly deletedAt: Date | undefined;
}

export interface TeamDetail {
  readonly id: string;
  readonly name: string;
  readonly branch: { readonly id: string; readonly name: string } | undefined;
  readonly deletedAt: Date | undefined;
}

/** Con qué verifica el segundo paso: una app autenticadora o un código por email (ADR 0063). */
export const TWO_FACTOR_METHOD_VALUES = ['app', 'email'] as const;
export type TwoFactorMethodValue = (typeof TWO_FACTOR_METHOD_VALUES)[number];

/** Quién está usando el panel: lo que muestra el menú de la cuenta. */
export interface SessionProfile {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly roles: readonly RoleSummary[];
  /** Entró con una contraseña temporal: no puede hacer nada hasta cambiarla. */
  readonly mustChangePassword: boolean;
  /** Tiene activa la verificación en dos pasos (la pantalla "Mi cuenta" la muestra). */
  readonly twoFactorEnabled: boolean;
  /** Con qué la verifica, si la tiene activa. */
  readonly twoFactorMethod: TwoFactorMethodValue | undefined;
  /**
   * Su rol la exige y todavía no la activó (ADR 0063): no puede hacer nada hasta configurarla.
   */
  readonly mustSetUpTwoFactor: boolean;
}

// ---------- Favoritos ----------

/** Qué se puede marcar como favorito: aparece en el panel lateral de favoritos (#2). */
export const FAVORITE_ENTITY_VALUES = ['client', 'property', 'development'] as const;
export type FavoriteEntityValue = (typeof FAVORITE_ENTITY_VALUES)[number];

/** Una página de la grilla como mucho: los favoritos se marcan sobre lo que se ve. */
export const MAX_FAVORITES_PER_REQUEST = 100;

export const FavoritesInputSchema = z.object({
  entityType: z.enum(FAVORITE_ENTITY_VALUES),
  ids: z.array(z.uuid()).min(1).max(MAX_FAVORITES_PER_REQUEST),
});
export type FavoritesInput = z.input<typeof FavoritesInputSchema>;
