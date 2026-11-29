import {
  ChangeDevelopmentStatusInputSchema,
  ChangeDevelopmentTagsInputSchema,
  CreateDevelopmentInputSchema,
  CreateDevelopmentUnitInputSchema,
  DevelopmentIdInputSchema,
  FindDevelopmentsByCodeInputSchema,
  ListDevelopmentHistoryQuerySchema,
  ListDevelopmentsQuerySchema,
  UpdateDevelopmentChancesInputSchema,
  UpdateDevelopmentDetailsInputSchema,
  UpdateDevelopmentFeaturesInputSchema,
  UpdateDevelopmentGeneralInputSchema,
  UpdateDevelopmentLocationInputSchema,
} from '@norde/core/properties/contracts';

import { defineTool, type McpTool } from '../tool';

// Emprendimientos (#7): listado, ficha, alta, secciones de la ficha, unidades y papelera.

const SECTION =
  'Reemplaza la sección entera: un campo que no mandes queda vacío (o en false). Leé la ficha con get_development y mandá todos los valores, cambiando solo lo pedido.';

export const DEVELOPMENT_TOOLS: readonly McpTool[] = [
  defineTool({
    name: 'search_developments',
    title: 'Buscar emprendimientos',
    description:
      'Lista paginada de emprendimientos, con filtros por texto, estado, tipo, estado de obra y etiqueta.',
    input: ListDevelopmentsQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.properties.listDevelopments.execute(input, actor),
  }),
  defineTool({
    name: 'find_developments_by_code',
    title: 'Buscar emprendimientos por código',
    description: 'Encuentra emprendimientos por su código de referencia.',
    input: FindDevelopmentsByCodeInputSchema,
    readOnly: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.findDevelopmentsByCode.execute(input, actor),
  }),
  defineTool({
    name: 'get_development',
    title: 'Ver la ficha de un emprendimiento',
    description:
      'La ficha completa de un emprendimiento por su ID: datos generales, ubicación, detalles de obra, amenities, etiquetas y agentes. Leela antes de editar. Sus unidades se listan con search_properties filtrando por developmentId.',
    input: DevelopmentIdInputSchema,
    readOnly: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.getDevelopmentDetail.execute(input, actor),
  }),
  defineTool({
    name: 'get_development_history',
    title: 'Historial de cambios de un emprendimiento',
    description: 'Quién cambió qué y cuándo en un emprendimiento (paginado).',
    input: ListDevelopmentHistoryQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.listDevelopmentHistory.execute(input, actor),
  }),
  defineTool({
    name: 'create_development',
    title: 'Crear un emprendimiento',
    description:
      'Da de alta un emprendimiento. El locationId sale de search_locations; el contacto comercial, de search_clients. Generá un UUID nuevo para idempotencyKey.',
    input: CreateDevelopmentInputSchema,
    run: (input, { useCases, actor }) =>
      useCases.properties.createDevelopment.execute(input, actor),
  }),
  defineTool({
    name: 'update_development_general',
    title: 'Editar datos generales del emprendimiento',
    description: `Edita nombre, tipo, título para portales, desarrolladora, contacto comercial y sitio web. ${SECTION}`,
    input: UpdateDevelopmentGeneralInputSchema,
    destructive: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.updateDevelopmentGeneral.execute(input, actor),
  }),
  defineTool({
    name: 'update_development_location',
    title: 'Editar la ubicación del emprendimiento',
    description: `Edita la dirección privada, la dirección publicada, la ubicación del catálogo y las coordenadas. ${SECTION}`,
    input: UpdateDevelopmentLocationInputSchema,
    destructive: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.updateDevelopmentLocation.execute(input, actor),
  }),
  defineTool({
    name: 'update_development_details',
    title: 'Editar detalles del emprendimiento',
    description: `Edita estado de obra, fecha de entrega, descripción, financiación, permuta y escritura inmediata. ${SECTION}`,
    input: UpdateDevelopmentDetailsInputSchema,
    destructive: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.updateDevelopmentDetails.execute(input, actor),
  }),
  defineTool({
    name: 'change_development_status',
    title: 'Cambiar el estado del emprendimiento',
    description:
      'Cambia el estado: loading (en carga, no se publica) o marketing (en comercialización, se publica).',
    input: ChangeDevelopmentStatusInputSchema,
    run: (input, { useCases, actor }) =>
      useCases.properties.changeDevelopmentStatus.execute(input, actor),
  }),
  defineTool({
    name: 'update_development_features',
    title: 'Editar amenities del emprendimiento',
    description:
      'Reemplaza los amenities del emprendimiento. Los IDs salen de list_features. Mandá la lista completa.',
    input: UpdateDevelopmentFeaturesInputSchema,
    destructive: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.updateDevelopmentFeatures.execute(input, actor),
  }),
  defineTool({
    name: 'update_development_chances',
    title: 'Editar los agentes del emprendimiento',
    description:
      'Reemplaza los agentes a los que se derivan las consultas del emprendimiento y sus chances. Los IDs de agentes salen de global_search con kinds ["agents"]. Mandá la lista completa.',
    input: UpdateDevelopmentChancesInputSchema,
    destructive: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.updateDevelopmentChances.execute(input, actor),
  }),
  defineTool({
    name: 'change_development_tags',
    title: 'Cambiar etiquetas del emprendimiento',
    description:
      'Reemplaza las etiquetas del emprendimiento. Los IDs salen de search_tags. Mandá la lista completa.',
    input: ChangeDevelopmentTagsInputSchema,
    destructive: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.changeDevelopmentTags.execute(input, actor),
  }),
  defineTool({
    name: 'create_development_unit',
    title: 'Crear una unidad del emprendimiento',
    description:
      'Agrega una unidad (una propiedad) al emprendimiento, con tipo, operación, precio, piso, unidad, ambientes y superficies. El precio va como texto en unidades ("150000"). Después se edita como cualquier propiedad.',
    input: CreateDevelopmentUnitInputSchema,
    run: (input, { useCases, actor }) =>
      useCases.properties.createDevelopmentUnit.execute(input, actor),
  }),
  defineTool({
    name: 'delete_development',
    title: 'Mandar un emprendimiento a la papelera',
    description: 'Baja lógica: el emprendimiento va a la papelera y se puede restaurar.',
    input: DevelopmentIdInputSchema,
    destructive: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.deleteDevelopment.execute(input, actor),
  }),
  defineTool({
    name: 'restore_development',
    title: 'Restaurar un emprendimiento',
    description: 'Saca un emprendimiento de la papelera.',
    input: DevelopmentIdInputSchema,
    run: (input, { useCases, actor }) =>
      useCases.properties.restoreDevelopment.execute(input, actor),
  }),
];
