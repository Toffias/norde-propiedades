import {
  ChangePropertyCodeInputSchema,
  ChangePropertyProducerInputSchema,
  ChangePropertyStatusInputSchema,
  ChangePropertyTagsInputSchema,
  CreatePropertyInputSchema,
  FindPropertiesByCodeInputSchema,
  ListCustomAttributesQuerySchema,
  ListFeaturesQuerySchema,
  ListPanelPropertiesQuerySchema,
  ListPropertyHistoryQuerySchema,
  ListTagGroupsQuerySchema,
  PropertyIdInputSchema,
  PropertyOwnerInputSchema,
  SearchLocationsQuerySchema,
  SearchTagsQuerySchema,
  UpdatePropertyCharacteristicsInputSchema,
  UpdatePropertyCustomAttributesInputSchema,
  UpdatePropertyDealInputSchema,
  UpdatePropertyDescriptionInputSchema,
  UpdatePropertyFeaturesInputSchema,
  UpdatePropertyInternalInfoInputSchema,
  UpdatePropertyLocationInputSchema,
  UpdatePropertyOperationsInputSchema,
  UpdatePropertyPublicationInputSchema,
} from '@norde/core/properties/contracts';

import { defineTool, type McpTool } from '../tool';

// Propiedades (#5, #6): buscador, ficha, alta, cada sección de la ficha, papelera y catálogos.
// Cada tool llama un solo caso de uso, con los mismos permisos y auditoría que el panel.

const AMOUNTS =
  'Los montos van como texto en unidades, sin separador de miles y con hasta dos decimales ("150000", "1500,50").';
/** Las secciones de la ficha se guardan enteras, como el formulario del panel. */
const SECTION =
  'Reemplaza la sección entera: un campo que no mandes queda vacío (o en false). Leé la ficha con get_property y mandá todos los valores, cambiando solo lo pedido.';

export const PROPERTY_TOOLS: readonly McpTool[] = [
  defineTool({
    name: 'search_properties',
    title: 'Buscar propiedades',
    description: `Lista paginada de propiedades del panel, con filtros y orden. Usala para encontrar propiedades por zona, tipo, operación, estado, precio o texto. ${AMOUNTS}`,
    input: ListPanelPropertiesQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.listPanelProperties.execute(input, actor),
  }),
  defineTool({
    name: 'find_properties_by_code',
    title: 'Buscar propiedades por código',
    description: 'Encuentra propiedades por su código de referencia (ej. "NOR1234").',
    input: FindPropertiesByCodeInputSchema,
    readOnly: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.findPropertiesByCode.execute(input, actor),
  }),
  defineTool({
    name: 'get_property',
    title: 'Ver la ficha de una propiedad',
    description:
      'La ficha completa de una propiedad por su ID: ubicación, operaciones y precios, características, ambientes, descripción, etiquetas, propietarios, captador y publicación. Leela antes de editar.',
    input: PropertyIdInputSchema,
    readOnly: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.getPanelPropertyDetail.execute(input, actor),
  }),
  defineTool({
    name: 'get_property_history',
    title: 'Historial de cambios de una propiedad',
    description: 'Quién cambió qué y cuándo en una propiedad (paginado).',
    input: ListPropertyHistoryQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.listPropertyHistory.execute(input, actor),
  }),
  defineTool({
    name: 'create_property',
    title: 'Crear una propiedad',
    description: `Da de alta una propiedad. Antes buscá los IDs de ubicación con search_locations. ${AMOUNTS}`,
    input: CreatePropertyInputSchema,
    run: (input, { useCases, actor }) => useCases.properties.createProperty.execute(input, actor),
  }),
  defineTool({
    name: 'update_property_location',
    title: 'Editar la ubicación de una propiedad',
    description: `Cambia la dirección, la ubicación del catálogo (locationId de search_locations) y si se publica la dirección. Sin coordenadas, la geolocaliza de nuevo. ${SECTION}`,
    input: UpdatePropertyLocationInputSchema,
    destructive: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.updatePropertyLocation.execute(input, actor),
  }),
  defineTool({
    name: 'change_property_code',
    title: 'Cambiar el código de una propiedad',
    description: 'Cambia el código de referencia de una propiedad.',
    input: ChangePropertyCodeInputSchema,
    run: (input, { useCases, actor }) =>
      useCases.properties.changePropertyCode.execute(input, actor),
  }),
  defineTool({
    name: 'update_property_operations',
    title: 'Editar operaciones y precios',
    description: `Reemplaza las operaciones de una propiedad (venta, alquiler, alquiler temporario) con sus precios y monedas. Mandá la lista completa: la que no mandes se quita. ${AMOUNTS}`,
    input: UpdatePropertyOperationsInputSchema,
    destructive: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.updatePropertyOperations.execute(input, actor),
  }),
  defineTool({
    name: 'change_property_status',
    title: 'Cambiar el estado de una propiedad',
    description:
      'Cambia el estado de una propiedad: draft (borrador), available (disponible), sold (vendida), rented (alquilada), paused (pausada) o withdrawn (retirada).',
    input: ChangePropertyStatusInputSchema,
    run: (input, { useCases, actor }) =>
      useCases.properties.changePropertyStatus.execute(input, actor),
  }),
  defineTool({
    name: 'update_property_characteristics',
    title: 'Editar características',
    description: `Edita ambientes, dormitorios, baños, toilettes, cocheras, antigüedad, orientación, estado, disposición, amoblado, apto profesional, superficies y medidas del lote. ${SECTION}`,
    input: UpdatePropertyCharacteristicsInputSchema,
    destructive: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.updatePropertyCharacteristics.execute(input, actor),
  }),
  defineTool({
    name: 'update_property_deal',
    title: 'Editar condiciones comerciales',
    description: `Edita las condiciones comerciales: exclusividad, acepta permuta, escritura inmediata, financiación, apto crédito y expensas mensuales en pesos. ${SECTION} ${AMOUNTS}`,
    input: UpdatePropertyDealInputSchema,
    destructive: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.updatePropertyDeal.execute(input, actor),
  }),
  defineTool({
    name: 'update_property_features',
    title: 'Editar servicios y amenities',
    description:
      'Reemplaza los servicios y amenities de una propiedad. Los IDs salen de list_features. Mandá la lista completa.',
    input: UpdatePropertyFeaturesInputSchema,
    destructive: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.updatePropertyFeatures.execute(input, actor),
  }),
  defineTool({
    name: 'update_property_description',
    title: 'Editar título y descripción',
    description: `Edita el título para portales y la descripción pública de una propiedad. ${SECTION}`,
    input: UpdatePropertyDescriptionInputSchema,
    destructive: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.updatePropertyDescription.execute(input, actor),
  }),
  defineTool({
    name: 'update_property_custom_attributes',
    title: 'Editar atributos personalizados',
    description:
      'Edita los atributos personalizados de una propiedad. Los atributos salen de list_custom_attributes.',
    input: UpdatePropertyCustomAttributesInputSchema,
    destructive: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.updatePropertyCustomAttributes.execute(input, actor),
  }),
  defineTool({
    name: 'change_property_tags',
    title: 'Cambiar etiquetas de una propiedad',
    description:
      'Reemplaza las etiquetas de una propiedad. Los IDs salen de search_tags. Mandá la lista completa.',
    input: ChangePropertyTagsInputSchema,
    destructive: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.changePropertyTags.execute(input, actor),
  }),
  defineTool({
    name: 'change_property_producer',
    title: 'Cambiar el captador',
    description:
      'Cambia el captador (agente responsable) de una propiedad. El ID del agente sale de global_search con kinds ["agents"].',
    input: ChangePropertyProducerInputSchema,
    run: (input, { useCases, actor }) =>
      useCases.properties.changePropertyProducer.execute(input, actor),
  }),
  defineTool({
    name: 'add_property_owner',
    title: 'Agregar un propietario',
    description:
      'Agrega un contacto como propietario de una propiedad. El ID del contacto sale de search_clients.',
    input: PropertyOwnerInputSchema,
    run: (input, { useCases, actor }) => useCases.properties.addPropertyOwner.execute(input, actor),
  }),
  defineTool({
    name: 'remove_property_owner',
    title: 'Quitar un propietario',
    description: 'Quita a un contacto de los propietarios de una propiedad.',
    input: PropertyOwnerInputSchema,
    destructive: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.removePropertyOwner.execute(input, actor),
  }),
  defineTool({
    name: 'update_property_internal_info',
    title: 'Editar información interna',
    description: `Edita la información interna (no se publica): responsable de mantenimiento, tasadores, dónde están las llaves, información legal y comentarios internos. ${SECTION}`,
    input: UpdatePropertyInternalInfoInputSchema,
    destructive: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.updatePropertyInternalInfo.execute(input, actor),
  }),
  defineTool({
    name: 'update_property_publication',
    title: 'Editar la publicación',
    description: `Edita la publicación: si sale en la web, si muestra el precio, si es destacada y si muestra la dirección exacta. ${SECTION}`,
    input: UpdatePropertyPublicationInputSchema,
    destructive: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.updatePropertyPublication.execute(input, actor),
  }),
  defineTool({
    name: 'delete_property',
    title: 'Mandar una propiedad a la papelera',
    description: 'Baja lógica: la propiedad va a la papelera y se puede restaurar.',
    input: PropertyIdInputSchema,
    destructive: true,
    run: (input, { useCases, actor }) => useCases.properties.deleteProperty.execute(input, actor),
  }),
  defineTool({
    name: 'restore_property',
    title: 'Restaurar una propiedad',
    description: 'Saca una propiedad de la papelera.',
    input: PropertyIdInputSchema,
    run: (input, { useCases, actor }) => useCases.properties.restoreProperty.execute(input, actor),
  }),
  defineTool({
    name: 'search_locations',
    title: 'Buscar ubicaciones',
    description:
      'Busca barrios, localidades y partidos del catálogo por nombre. Devuelve los IDs que piden las propiedades y los emprendimientos.',
    input: SearchLocationsQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.properties.searchLocations.execute(input, actor),
  }),
  defineTool({
    name: 'list_features',
    title: 'Listar servicios y amenities',
    description: 'El catálogo de servicios y amenities (paginado), con sus IDs.',
    input: ListFeaturesQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.properties.listFeatures.execute(input, actor),
  }),
  defineTool({
    name: 'list_property_tag_groups',
    title: 'Listar grupos de etiquetas',
    description: 'Los grupos de etiquetas de propiedades y emprendimientos (paginado).',
    input: ListTagGroupsQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.properties.listTagGroups.execute(input, actor),
  }),
  defineTool({
    name: 'search_tags',
    title: 'Buscar etiquetas',
    description: 'Busca etiquetas de propiedades y emprendimientos por nombre, con sus IDs.',
    input: SearchTagsQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.properties.searchTags.execute(input, actor),
  }),
  defineTool({
    name: 'list_custom_attributes',
    title: 'Listar atributos personalizados',
    description: 'Los atributos personalizados de las propiedades (paginado), con sus IDs y tipos.',
    input: ListCustomAttributesQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) =>
      useCases.properties.listCustomAttributes.execute(input, actor),
  }),
];
