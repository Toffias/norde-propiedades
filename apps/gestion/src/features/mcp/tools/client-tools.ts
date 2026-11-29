import {
  AddClientNoteInputSchema,
  ChangeClientTagsInputSchema,
  CheckClientDuplicatesInputSchema,
  ClientIdInputSchema,
  CreateClientInputSchema,
  ListClientActivityQuerySchema,
  ListClientHistoryQuerySchema,
  ListClientsQuerySchema,
  ReassignClientInputSchema,
  SearchClientTagsQuerySchema,
  UpdateClientDetailsInputSchema,
} from '@norde/core/clients/contracts';
import { GlobalSearchQuerySchema } from '@norde/core/reporting';

import { defineTool, type McpTool } from '../tool';

// Contactos (#8): agenda, ficha, alta, edición, etiquetas, notas, reasignación y papelera. Más el
// buscador de la barra superior, que también encuentra agentes.

export const CLIENT_TOOLS: readonly McpTool[] = [
  defineTool({
    name: 'global_search',
    title: 'Buscar en todo el panel',
    description:
      'Busca a la vez contactos, propiedades, emprendimientos y agentes (usuarios del equipo) por texto. Trae los primeros de cada tipo. Usala para encontrar el ID de un agente (kinds ["agents"]).',
    input: GlobalSearchQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.search.globalSearch.execute(input, actor),
  }),
  defineTool({
    name: 'search_clients',
    title: 'Buscar contactos',
    description:
      'Lista paginada de contactos, con filtros por texto, agente, sucursal, tipo, etiqueta, propietarios y fechas.',
    input: ListClientsQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.clients.listClients.execute(input, actor),
  }),
  defineTool({
    name: 'get_client',
    title: 'Ver la ficha de un contacto',
    description:
      'La ficha completa de un contacto por su ID: datos, teléfonos, emails, tipos, perfil, agente y etiquetas. Leela antes de editar.',
    input: ClientIdInputSchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.clients.getClientDetail.execute(input, actor),
  }),
  defineTool({
    name: 'get_client_history',
    title: 'Historial de cambios de un contacto',
    description: 'Quién cambió qué y cuándo en un contacto (paginado).',
    input: ListClientHistoryQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.clients.listClientHistory.execute(input, actor),
  }),
  defineTool({
    name: 'get_client_activity',
    title: 'Actividad de un contacto',
    description:
      'La actividad de un contacto (paginada): notas, cambios de estado, envíos, consultas y mensajes.',
    input: ListClientActivityQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.clients.listClientActivity.execute(input, actor),
  }),
  defineTool({
    name: 'check_client_duplicates',
    title: 'Buscar contactos duplicados',
    description:
      'Antes de crear un contacto, busca si ya existe uno con el mismo nombre, teléfono o email.',
    input: CheckClientDuplicatesInputSchema,
    readOnly: true,
    run: (input, { useCases, actor }) =>
      useCases.clients.checkClientDuplicates.execute(input, actor),
  }),
  defineTool({
    name: 'create_client',
    title: 'Crear un contacto',
    description:
      'Da de alta un contacto. Antes corré check_client_duplicates. Generá un UUID nuevo para idempotencyKey.',
    input: CreateClientInputSchema,
    run: (input, { useCases, actor }) => useCases.clients.createClient.execute(input, actor),
  }),
  defineTool({
    name: 'update_client',
    title: 'Editar un contacto',
    description:
      'Edita nombre, tipo de contacto, teléfonos, emails, tipos de cliente y perfil (empresa, cargo, documento, dirección, etc.). Reemplaza todo: un campo que no mandes queda vacío. Leé la ficha con get_client y mandá todos los valores, cambiando solo lo pedido.',
    input: UpdateClientDetailsInputSchema,
    destructive: true,
    run: (input, { useCases, actor }) => useCases.clients.updateClientDetails.execute(input, actor),
  }),
  defineTool({
    name: 'reassign_client',
    title: 'Reasignar un contacto',
    description:
      'Cambia el agente asignado a un contacto. El ID del agente sale de global_search con kinds ["agents"].',
    input: ReassignClientInputSchema,
    run: (input, { useCases, actor }) => useCases.clients.reassignClient.execute(input, actor),
  }),
  defineTool({
    name: 'change_client_tags',
    title: 'Cambiar etiquetas de un contacto',
    description:
      'Reemplaza las etiquetas de un contacto. Los IDs salen de search_client_tags. Mandá la lista completa.',
    input: ChangeClientTagsInputSchema,
    destructive: true,
    run: (input, { useCases, actor }) => useCases.clients.changeClientTags.execute(input, actor),
  }),
  defineTool({
    name: 'add_client_note',
    title: 'Agregar una nota a un contacto',
    description:
      'Agrega una nota a la actividad de un contacto (opcionalmente, de una oportunidad). Generá un UUID nuevo para idempotencyKey.',
    input: AddClientNoteInputSchema,
    run: (input, { useCases, actor }) => useCases.clients.addClientNote.execute(input, actor),
  }),
  defineTool({
    name: 'search_client_tags',
    title: 'Buscar etiquetas de contactos',
    description: 'Busca etiquetas de contactos por nombre o grupo, con sus IDs.',
    input: SearchClientTagsQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.clients.searchClientTags.execute(input, actor),
  }),
  defineTool({
    name: 'delete_client',
    title: 'Mandar un contacto a la papelera',
    description: 'Baja lógica: el contacto va a la papelera y se puede restaurar.',
    input: ClientIdInputSchema,
    destructive: true,
    run: (input, { useCases, actor }) => useCases.clients.deleteClient.execute(input, actor),
  }),
  defineTool({
    name: 'restore_client',
    title: 'Restaurar un contacto',
    description: 'Saca un contacto de la papelera.',
    input: ClientIdInputSchema,
    run: (input, { useCases, actor }) => useCases.clients.restoreClient.execute(input, actor),
  }),
];
