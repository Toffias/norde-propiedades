import {
  BranchIdInputSchema,
  ListBranchesQuerySchema,
  ListRolesQuerySchema,
  ListTeamsQuerySchema,
  ListUsersQuerySchema,
  RoleIdInputSchema,
  TeamIdInputSchema,
  UserIdInputSchema,
} from '@norde/core/identity/contracts';
import { ListReferenceCodeSequencesQuerySchema } from '@norde/core/settings/contracts';
import { z } from 'zod';

import { defineTool, type McpTool } from '../tool';

// Configuración del sistema: Mi empresa y la organización (usuarios, roles, sucursales, equipos),
// solo de lectura. Editar usuarios, roles y permisos queda en el panel.

const NoInputSchema = z.object({});

export const SETTINGS_TOOLS: readonly McpTool[] = [
  defineTool({
    name: 'get_company_settings',
    title: 'Configuración de la empresa',
    description:
      'Mi empresa: datos generales, marca, marca de agua, pie de las descripciones en portales, opciones de los PDF y remitente de los emails.',
    input: NoInputSchema,
    readOnly: true,
    run: (_input, { useCases, actor }) => useCases.settings.getCompanySettings.execute({}, actor),
  }),
  defineTool({
    name: 'get_property_configuration',
    title: 'Configuración de propiedades',
    description:
      'La configuración de propiedades: los tipos de propiedad habilitados y sus opciones, y las columnas de la grilla.',
    input: NoInputSchema,
    readOnly: true,
    run: (_input, { useCases, actor }) =>
      useCases.properties.getPropertyConfiguration.execute(actor),
  }),
  defineTool({
    name: 'list_reference_code_sequences',
    title: 'Códigos de referencia',
    description:
      'Las secuencias de códigos de referencia de propiedades y emprendimientos: prefijo y próximo número. Paginado.',
    input: ListReferenceCodeSequencesQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) =>
      useCases.settings.listReferenceCodeSequences.execute(input, actor),
  }),
  defineTool({
    name: 'list_users',
    title: 'Listar usuarios',
    description:
      'Los usuarios del panel con su rol, sucursal y estado (activo o suspendido). Paginado, con búsqueda.',
    input: ListUsersQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.identity.listUsers.execute(input, actor),
  }),
  defineTool({
    name: 'get_user_permissions',
    title: 'Permisos de un usuario',
    description:
      'Los permisos de un usuario: los de su rol y los propios que se le dieron o quitaron. Usala para entender un error Forbidden.',
    input: UserIdInputSchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.identity.getUserPermissions.execute(input, actor),
  }),
  defineTool({
    name: 'list_roles',
    title: 'Listar roles',
    description: 'Los roles del panel y cuántos usuarios tiene cada uno. Paginado.',
    input: ListRolesQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.identity.listRoles.execute(input, actor),
  }),
  defineTool({
    name: 'get_role',
    title: 'Ver un rol',
    description: 'Un rol con todos sus permisos.',
    input: RoleIdInputSchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.identity.getRole.execute(input, actor),
  }),
  defineTool({
    name: 'list_branches',
    title: 'Listar sucursales',
    description: 'Las sucursales de la empresa. Paginado.',
    input: ListBranchesQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.identity.listBranches.execute(input, actor),
  }),
  defineTool({
    name: 'get_branch',
    title: 'Ver una sucursal',
    description: 'Los datos de una sucursal: dirección, contacto y si es la principal.',
    input: BranchIdInputSchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.identity.getBranch.execute(input, actor),
  }),
  defineTool({
    name: 'list_teams',
    title: 'Listar equipos',
    description: 'Los equipos de trabajo. Paginado.',
    input: ListTeamsQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.identity.listTeams.execute(input, actor),
  }),
  defineTool({
    name: 'get_team',
    title: 'Ver un equipo',
    description: 'Un equipo con sus integrantes.',
    input: TeamIdInputSchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.identity.getTeam.execute(input, actor),
  }),
];
