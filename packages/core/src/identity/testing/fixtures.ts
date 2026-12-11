// Datos de prueba de identity: usuarios y actores de ejemplo para los tests de casos de uso.

import { Actor, Email, parseId, Phone, type Permission, type Result } from '../../shared';
import { PERMISSION_CATALOG } from '../domain/permission-catalog';
import type { BranchSnapshot } from '../domain/branch';
import type { RoleSnapshot } from '../domain/role';
import type { TeamSnapshot } from '../domain/team';
import type { UserSnapshot } from '../domain/user';

export const TEST_NOW = new Date('2026-10-01T12:00:00Z');
export const ROLE_AGENT_ID = '00000000-0000-7000-8000-00000000000a';
export const ROLE_MANAGER_ID = '00000000-0000-7000-8000-00000000000b';
export const ADMIN_USER_ID = '00000000-0000-7000-8000-0000000000aa';

/**
 * Administrador del panel: todos los recursos del catálogo, como el rol Administrador. Puede dar
 * cualquier permiso y administrar a cualquier usuario (#221).
 */
export const TEST_ADMIN = Actor.user(
  ADMIN_USER_ID,
  PERMISSION_CATALOG.flatMap((group) => group.resources).map(
    (resource): Permission => `${resource.resource}:*`,
  ),
).withCorrelation('req-1');
/** Agente sin permisos sobre usuarios. */
export const TEST_AGENT = Actor.user('00000000-0000-7000-8000-0000000000bb', ['clients:read']);

function unwrap<T, E>(result: Result<T, E>): T {
  if (result.isErr()) throw new Error('Invalid test fixture');
  return result.value;
}

/** `Id<'User'>` a partir de un UUID de prueba. */
export function testUserId(raw: string) {
  return unwrap(parseId<'User'>(raw));
}

/** `Id<'Role'>` a partir de un UUID de prueba. */
export function testRoleId(raw: string) {
  return unwrap(parseId<'Role'>(raw));
}

export function roleSnapshot(
  overrides: Partial<Omit<RoleSnapshot, 'id'>> & { readonly id?: string } = {},
): RoleSnapshot {
  const { id, ...rest } = overrides;
  return {
    id: testRoleId(id ?? ROLE_AGENT_ID),
    key: 'asesor',
    name: 'Asesor',
    description: undefined,
    isSystem: false,
    permissions: ['clients:read'],
    deletedAt: undefined,
    createdAt: new Date('2026-09-01T12:00:00Z'),
    updatedAt: new Date('2026-09-01T12:00:00Z'),
    ...rest,
  };
}

export const MAIN_BRANCH_ID = '00000000-0000-7000-8000-0000000000b1';
export const TEAM_ID = '00000000-0000-7000-8000-0000000000c1';

export function branchSnapshot(
  overrides: Partial<Omit<BranchSnapshot, 'id'>> & { readonly id?: string } = {},
): BranchSnapshot {
  const { id, ...rest } = overrides;
  return {
    id: unwrap(parseId<'Branch'>(id ?? MAIN_BRANCH_ID)),
    name: 'Casa central',
    logoUrl: undefined,
    pdfContactText: undefined,
    contactSchedule: undefined,
    address: 'Av. Cabildo 1234, CABA',
    email: undefined,
    phone: undefined,
    whatsapp: unwrap(Phone.create('+5491140001000')),
    isMain: true,
    deletedAt: undefined,
    createdAt: new Date('2026-09-01T12:00:00Z'),
    updatedAt: new Date('2026-09-01T12:00:00Z'),
    ...rest,
  };
}

export function teamSnapshot(
  overrides: Partial<Omit<TeamSnapshot, 'id'>> & { readonly id?: string } = {},
): TeamSnapshot {
  const { id, ...rest } = overrides;
  return {
    id: unwrap(parseId<'Team'>(id ?? TEAM_ID)),
    name: 'Alquileres',
    branchId: undefined,
    deletedAt: undefined,
    createdAt: new Date('2026-09-01T12:00:00Z'),
    updatedAt: new Date('2026-09-01T12:00:00Z'),
    ...rest,
  };
}

export function userSnapshot(overrides: Partial<UserSnapshot> = {}): UserSnapshot {
  return {
    id: testUserId('00000000-0000-7000-8000-000000000001'),
    name: 'Camila Pérez',
    email: unwrap(Email.create('camila@norde.com.ar')),
    phone: unwrap(Phone.create('+5491166899124')),
    status: 'active',
    branchId: MAIN_BRANCH_ID,
    roleIds: [ROLE_AGENT_ID],
    permissions: [],
    defaultAssignee: false,
    mustChangePassword: false,
    createdAt: new Date('2026-09-01T12:00:00Z'),
    updatedAt: new Date('2026-09-01T12:00:00Z'),
    ...overrides,
  };
}

// Contraseñas de prueba: solo para los fakes, no son secretos.
export const TEMPORARY_PASSWORD = 'temporal-12345'; // gitleaks:allow
export const OWN_PASSWORD = 'mi-clave-nueva-1'; // gitleaks:allow
export const OTHER_PASSWORD = 'otra-clave-123'; // gitleaks:allow
