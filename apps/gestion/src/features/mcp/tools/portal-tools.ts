import {
  ChangeListingPlanInputSchema,
  ChangeListingTypeInputSchema,
  DevelopmentListingsInputSchema,
  DiagnosePortalListingsInputSchema,
  DiagnoseZonapropInputSchema,
  LinkDevelopmentListingInputSchema,
  LinkPortalListingInputSchema,
  ListingIdInputSchema,
  ListRemoteDevelopmentsInputSchema,
  ListRemoteListingsInputSchema,
  PortalInputSchema,
  PropertyListingsInputSchema,
  RequestDevelopmentPublicationInputSchema,
  RequestPublicationInputSchema,
  SendZonapropTestLeadInputSchema,
  SetPortalAccountEnabledInputSchema,
  ValidateMercadoLibreListingInputSchema,
} from '@norde/core/portals/contracts';
import { ListPortalPublicationsQuerySchema } from '@norde/core/reporting/contracts';
import { err } from '@norde/core/shared';
import { z } from 'zod';

import { defineTool, type McpTool, type McpToolContext, type ToolOutcome } from '../tool';

// Portales (#14): difusión en MercadoLibre y Zonaprop. Leer cuentas, avisos y estadísticas;
// publicar, pausar, reanudar, dar de baja, resincronizar y vincular avisos. Cada tool es el mismo
// caso de uso que la pestaña Difusión de la ficha o Mi empresa → Portales, con sus permisos. Las
// publicaciones se procesan en segundo plano: después de pedir una, se lee su estado con
// get_property_listings. Conectar y desconectar cuentas queda en el panel (OAuth).

/** El panel corre sin portales (`PORTALS_ENABLED` apagado). */
const PORTALS_DISABLED = { type: 'PortalsDisabled' } as const;

type Portals = NonNullable<McpToolContext['useCases']['portals']>;

/** Corre el caso de uso de portales, o avisa que el panel no tiene portales. */
function withPortals(
  context: McpToolContext,
  run: (portals: Portals) => Promise<ToolOutcome>,
): Promise<ToolOutcome> {
  const { portals } = context.useCases;
  return portals ? run(portals) : Promise.resolve(err(PORTALS_DISABLED));
}

const PORTALS =
  'Portales: mercadolibre (propiedades, un aviso por operación, con plan: silver, gold o gold_premium), mercadolibre_developments (emprendimientos en ML) y zonaprop (un aviso por propiedad, con plan).';
const ASYNC =
  'Se procesa en segundo plano: leé el resultado con get_property_listings (o get_development_listings); si falla, el motivo queda en lastError.';
const LISTING_ID =
  'listingId es el ID de la publicación del sistema (get_property_listings), no el del portal.';

const NoInputSchema = z.object({});

export const PORTAL_TOOLS: readonly McpTool[] = [
  defineTool({
    name: 'list_portal_accounts',
    title: 'Ver las cuentas de portales',
    description: `Las cuentas de portales conectadas: si están activas, cómo se conectaron, cuántos avisos tiene cada una y contra qué ambiente trabajan (environment: production o sandbox; los avisos del sandbox de Zonaprop no se ven en zonaprop.com.ar). ${PORTALS} Necesita permiso para administrar portales.`,
    input: NoInputSchema,
    readOnly: true,
    run: (_input, context) =>
      withPortals(context, (portals) => portals.listAccounts.execute({}, context.actor)),
  }),
  defineTool({
    name: 'get_portal_credits',
    title: 'Ver los créditos de un portal',
    description: `Los créditos o cupos disponibles para publicar en un portal, por plan. ${PORTALS}`,
    input: PortalInputSchema,
    readOnly: true,
    run: (input, context) =>
      withPortals(context, (portals) => portals.getCredits.execute(input, context.actor)),
  }),
  defineTool({
    name: 'get_portal_packages',
    title: 'Ver los paquetes de MercadoLibre',
    description: `Los paquetes contratados de la cuenta de MercadoLibre (avisos simples y destacados, usados y disponibles). ${PORTALS}`,
    input: PortalInputSchema,
    readOnly: true,
    run: (input, context) =>
      withPortals(context, (portals) => portals.getPackages.execute(input, context.actor)),
  }),
  defineTool({
    name: 'get_property_listings',
    title: 'Ver las publicaciones de una propiedad',
    description:
      'La pestaña Difusión de una propiedad: cada publicación (portal, operación, simple o destacado, plan, estado, intención, ID y link en el portal, último error y última sincronización) y en qué portales se puede publicar. Usala para diagnosticar por qué un aviso no está online: mirá status y lastError.',
    input: PropertyListingsInputSchema,
    readOnly: true,
    run: (input, context) =>
      withPortals(context, (portals) => portals.getPropertyListings.execute(input, context.actor)),
  }),
  defineTool({
    name: 'get_development_listings',
    title: 'Ver las publicaciones de un emprendimiento',
    description:
      'Las publicaciones de un emprendimiento en los portales, con su estado, link y último error, y en qué portales se puede publicar.',
    input: DevelopmentListingsInputSchema,
    readOnly: true,
    run: (input, context) =>
      withPortals(context, (portals) =>
        portals.getDevelopmentListings.execute(input, context.actor),
      ),
  }),
  defineTool({
    name: 'get_listing_stats',
    title: 'Ver las estadísticas de un aviso',
    description: `Visitas, preguntas, vistas del teléfono y WhatsApp de un aviso, leídas del portal. ${LISTING_ID}`,
    input: ListingIdInputSchema,
    readOnly: true,
    run: (input, context) =>
      withPortals(context, (portals) => portals.getListingStats.execute(input, context.actor)),
  }),
  defineTool({
    name: 'publish_property',
    title: 'Publicar una propiedad en un portal',
    description: `Publica una propiedad en un portal, o la vuelve a publicar. En MercadoLibre elegí la operación (sale, rent, temporary_rent) y el plan (silver = Plata, gold = Oro, gold_premium = Oro Premium; sin plan, silver); en Zonaprop, el plan. Los planes con cupo salen de get_portal_credits. Consume créditos del portal: confirmalo con el usuario. Si el portal ya tiene online avisos de la propiedad que publicó otro sistema (ListingAlreadyOnPortal), mostráselos al usuario y ofrecé vincular uno (link_listing); mandá allowDuplicate: true solo si el usuario decide publicar un aviso adicional, o si no se pudieron revisar (ListingsCheckUnavailable) y decide publicar igual. ${PORTALS} ${ASYNC}`,
    input: RequestPublicationInputSchema,
    run: (input, context) =>
      withPortals(context, (portals) => portals.requestPublication.execute(input, context.actor)),
  }),
  defineTool({
    name: 'publish_development',
    title: 'Publicar un emprendimiento en un portal',
    description: `Publica un emprendimiento con sus unidades disponibles en un portal, o lo vuelve a publicar, con el plan de emprendimientos de la cuenta. Consume créditos del portal: confirmalo con el usuario. ${ASYNC}`,
    input: RequestDevelopmentPublicationInputSchema,
    run: (input, context) =>
      withPortals(context, (portals) =>
        portals.requestDevelopmentPublication.execute(input, context.actor),
      ),
  }),
  defineTool({
    name: 'pause_listing',
    title: 'Pausar un aviso',
    description: `Pausa un aviso en el portal (deja de verse, se puede reanudar). ${LISTING_ID} ${ASYNC}`,
    input: ListingIdInputSchema,
    run: (input, context) =>
      withPortals(context, (portals) => portals.pauseListing.execute(input, context.actor)),
  }),
  defineTool({
    name: 'resume_listing',
    title: 'Reanudar un aviso',
    description: `Reactiva un aviso pausado. ${LISTING_ID} ${ASYNC}`,
    input: ListingIdInputSchema,
    run: (input, context) =>
      withPortals(context, (portals) => portals.resumeListing.execute(input, context.actor)),
  }),
  defineTool({
    name: 'unpublish_listing',
    title: 'Dar de baja un aviso',
    description: `Finaliza un aviso en el portal. En MercadoLibre no se puede reactivar: para volver a verlo hay que publicarlo de nuevo (y consume otro crédito). Confirmalo con el usuario. ${LISTING_ID} ${ASYNC}`,
    input: ListingIdInputSchema,
    destructive: true,
    run: (input, context) =>
      withPortals(context, (portals) => portals.unpublishListing.execute(input, context.actor)),
  }),
  defineTool({
    name: 'resync_listing',
    title: 'Resincronizar un aviso',
    description: `Vuelve a mandar al portal los datos actuales de la propiedad (precio, descripción, fotos). Usala después de un error o si el aviso quedó desactualizado. En MercadoLibre, si falló un alta sin ID, puede consumir un cupo al reintentar. Confirmalo con el usuario. Si devuelve ListingAlreadyOnPortal o ListingsCheckUnavailable, informá el resultado y no repitas el alta. ${LISTING_ID} ${ASYNC}`,
    input: ListingIdInputSchema,
    run: (input, context) =>
      withPortals(context, (portals) => portals.resyncListing.execute(input, context.actor)),
  }),
  defineTool({
    name: 'change_listing_type',
    title: 'Cambiar un aviso a simple o destacado',
    description: `Ya no aplica a las propiedades: en MercadoLibre y Zonaprop el tipo lo da el plan (usá change_listing_plan). Devuelve ListingTypeFixed. ${LISTING_ID} ${ASYNC}`,
    input: ChangeListingTypeInputSchema,
    run: (input, context) =>
      withPortals(context, (portals) => portals.changeListingType.execute(input, context.actor)),
  }),
  defineTool({
    name: 'change_listing_plan',
    title: 'Cambiar el plan de un aviso',
    description: `Cambia el plan de un aviso: en Zonaprop SIMPLE, HOME…; en MercadoLibre silver, gold o gold_premium (destacarlo o pasarlo a simple). Los disponibles salen de get_portal_credits. ${LISTING_ID} ${ASYNC}`,
    input: ChangeListingPlanInputSchema,
    run: (input, context) =>
      withPortals(context, (portals) => portals.changeListingPlan.execute(input, context.actor)),
  }),
  defineTool({
    name: 'list_remote_listings',
    title: 'Ver los avisos online de una cuenta',
    description: `Los avisos que están online en la cuenta del portal (también los que publicó Tokko), con la propiedad que les corresponde por código y si ya están vinculados. Paginado. ${PORTALS}`,
    input: ListRemoteListingsInputSchema,
    readOnly: true,
    run: (input, context) =>
      withPortals(context, (portals) => portals.listRemoteListings.execute(input, context.actor)),
  }),
  defineTool({
    name: 'link_listing',
    title: 'Vincular un aviso existente a una propiedad',
    description:
      'Vincula un aviso que ya está online (por ejemplo, publicado desde Tokko) a una propiedad, sin republicarlo: desde ahí el sistema lo mantiene. remoteId es el link del aviso o su número.',
    input: LinkPortalListingInputSchema,
    run: (input, context) =>
      withPortals(context, (portals) => portals.linkListing.execute(input, context.actor)),
  }),
  defineTool({
    name: 'list_remote_developments',
    title: 'Ver los emprendimientos online de una cuenta',
    description:
      'Los emprendimientos que están online en la cuenta del portal, con el de Norde que les corresponde por código y si ya están vinculados. Paginado.',
    input: ListRemoteDevelopmentsInputSchema,
    readOnly: true,
    run: (input, context) =>
      withPortals(context, (portals) =>
        portals.listRemoteDevelopments.execute(input, context.actor),
      ),
  }),
  defineTool({
    name: 'link_development_listing',
    title: 'Vincular un emprendimiento existente',
    description:
      'Vincula un emprendimiento que ya está online en el portal a un emprendimiento de Norde, sin republicarlo. remoteId es el link o el número del aviso.',
    input: LinkDevelopmentListingInputSchema,
    run: (input, context) =>
      withPortals(context, (portals) =>
        portals.linkDevelopmentListing.execute(input, context.actor),
      ),
  }),
  defineTool({
    name: 'set_portal_account_enabled',
    title: 'Activar o desactivar una cuenta de portal',
    description:
      'Activa o desactiva una cuenta de portal. Desactivada, no se publica ni se sincroniza nada en ella. Confirmalo con el usuario.',
    input: SetPortalAccountEnabledInputSchema,
    destructive: true,
    run: (input, context) =>
      withPortals(context, (portals) => portals.setAccountEnabled.execute(input, context.actor)),
  }),
  defineTool({
    name: 'get_publication_overview',
    title: 'Resumen de difusión',
    description:
      'La pantalla Difusión: por portal, cuántas propiedades y emprendimientos están publicados, pausados, con error o sin publicar.',
    input: NoInputSchema,
    readOnly: true,
    run: (_input, { useCases, actor }) =>
      useCases.reporting.getPublicationOverview.execute({}, actor),
  }),
  defineTool({
    name: 'list_portal_publications',
    title: 'Listar publicaciones de un portal',
    description:
      'Las publicaciones de un portal por grupo (bucket: publicadas, con error, pausadas, sin publicar…), de propiedades (kind property) o emprendimientos (kind development). Paginado. Usala con el bucket de error para encontrar todos los avisos con problemas.',
    input: ListPortalPublicationsQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) =>
      useCases.reporting.listPortalPublications.execute(input, actor),
  }),
  defineTool({
    name: 'get_portal_alerts',
    title: 'Alertas de portales',
    description:
      'Las alertas de portales del Inicio: los avisos que necesitan atención (con error, pausados por el portal o con el pago pendiente).',
    input: NoInputSchema,
    readOnly: true,
    run: (_input, { useCases, actor }) => useCases.reporting.getPortalAlerts.execute({}, actor),
  }),
  defineTool({
    name: 'diagnose_portal_listings',
    title: 'Diagnosticar avisos de MercadoLibre',
    description:
      'Solo lectura: cómo ve MercadoLibre hasta 5 avisos de la cuenta conectada (estado, sub_status, tags, tipo, fechas, atributos, tamaños y calidad de fotos, ubicación como la guardó ML (niveles y coordenadas, sin el texto de la dirección), forma de contacto `contact_shape` sin datos personales, largo de la descripción y última moderación, con `moderationRead` para saber si se pudo leer), todos los paquetes de la cuenta, el estado de la cuenta para publicar (`account`, sin datos personales) y otras lecturas de soporte con su status HTTP: por aviso (`probes`: infracciones, tipos de aviso disponibles, salud y acciones de salud) y por cuenta (`accountProbes`: aplicaciones con permiso sobre la cuenta, avisos de MercadoLibre al vendedor y cupo Plata). Usala para entender por qué ML cierra o pausa un aviso, comparándolo con uno que sigue activo. No modifica nada. Necesita permiso para administrar portales.' +
      ' Con un solo aviso propio, includeSecondaryPictures diagnostica la galería e includeReferenceMatches busca otros IDs por SKU o referencia del vendedor.',
    input: DiagnosePortalListingsInputSchema,
    readOnly: true,
    run: (input, context) =>
      withPortals(context, (portals) => portals.diagnoseListings.execute(input, context.actor)),
  }),
  defineTool({
    name: 'diagnose_zonaprop',
    title: 'Diagnosticar avisos y cuenta de Zonaprop',
    description:
      'Solo lectura: cómo ve Zonaprop hasta 5 avisos y, con includeAccount, la cuenta, leído en vivo de la API de Open Navent. Cada lectura trae su status HTTP y el cuerpo que dio Zonaprop, sin token, sin secretos y sin datos personales (los datos de contacto y, en los mensajes, nombres y textos aparecen como "[oculto]"). Por aviso (`probes`): listing (el aviso como lo guardó Zonaprop: título, precios, ubicación, características, largo de la descripción y cantidad de fotos), status (estado ONLINE/OFFLINE/EN_ESPERA, fechas, errores, warnings, idAvisoNavplat y estado de las imágenes), quality (calidad y validaciones), discovery (ID interno), performance (visitas e interesados) y messages (los mensajes del aviso). Un emprendimiento trae development y status. Por cuenta (`account`): availability (créditos por plan), quality, reputation, callbacks (URL y header configurados) y agencies (agencyListed: si la inmobiliaria sigue asociada a la integración de Norde; null si la lista no se pudo leer), inbox (los contactos de toda la inmobiliaria de los últimos 2 días, como los lee la bandeja de consultas, mensaje por mensaje; hasta 100, con el total) e inboxLatest (la otra lista que lee la bandeja: un solo registro por persona y aviso, con el último mensaje). En los contactos, "[relleno: …]" es un relleno del portal y "[oculto, no es válido]" un email o teléfono mal formado: sin un email ni un teléfono válidos, el contacto no entra a la bandeja. Un contacto que está en messages y en ninguna de las dos es uno que Zonaprop no informa en las listas que se leen. Si falla el login, cada lectura trae stage: \'login\' con el status y el cuerpo del login (por ejemplo 521 si el sandbox está apagado, fuera de las 7 a 21 h de Argentina), y el endpoint no se llegó a pedir. `environment` dice si es el sandbox, cuyos avisos no tienen página pública. Pedí los avisos con listingIds (el ID de la publicación del sistema, de get_property_listings o list_portal_publications; trae también `local`, cómo la guarda el sistema) o con codes (el codigoAviso en Zonaprop, por ejemplo el reference de list_remote_listings para un aviso de Tokko; kind development para un emprendimiento). `skipped` dice qué publicaciones no se leyeron y por qué. No modifica nada. Necesita permiso para administrar portales.',
    input: DiagnoseZonapropInputSchema,
    readOnly: true,
    run: (input, context) =>
      withPortals(context, (portals) => portals.diagnoseZonaprop.execute(input, context.actor)),
  }),
  defineTool({
    name: 'send_zonaprop_test_lead',
    title: 'Generar una consulta de prueba en Zonaprop (sandbox)',
    description:
      'Solo en el sandbox de Zonaprop: pide a Zonaprop que genere una consulta de prueba sobre un aviso de propiedad (event CONTACTO_MENSAJE, por defecto, o CONTACTO), con datos de contacto ficticios ("Prueba Norde", prueba@example.com). Zonaprop la manda al callback configurado ("Recibir las consultas al instante" en Mi empresa → Portales); si llega, entra a la bandeja de consultas como cualquier otra, pendiente de asignar (no crea un contacto hasta que se asigna). Indicá listingId (la publicación del sistema) o code (el codigoAviso). En producción devuelve PortalNotSandbox y no hace nada; sin ZONAPROP_CALLBACK_TOKEN en el servidor, PortalNotConfigured. Devuelve el status y la respuesta de Zonaprop. Después revisá la bandeja de consultas y diagnose_zonaprop (messages e inbox). Cada consulta lleva la hora en el texto, así que se pueden mandar varias sobre el mismo aviso. Necesita permiso para administrar portales.',
    input: SendZonapropTestLeadInputSchema,
    run: (input, context) =>
      withPortals(context, (portals) => portals.sendZonapropTestLead.execute(input, context.actor)),
  }),
  defineTool({
    name: 'validate_mercadolibre_listing',
    title: 'Validar el alta de un aviso de MercadoLibre',
    description:
      'Valida el cuerpo de alta actual de una publicación de propiedad, con su ID local (get_property_listings) y el ID del vendedor conectado (list_portal_accounts). compareWithoutAttribute compara ambos resultados manteniendo todo el cuerpo idéntico salvo ese atributo. Usa /items/validate, sin publicar ni consumir cupo. Devuelve HTTP y códigos sin exponer el contenido de la ficha. Necesita permiso para administrar portales.',
    input: ValidateMercadoLibreListingInputSchema,
    readOnly: true,
    run: (input, context) =>
      withPortals(context, (portals) =>
        portals.validateMercadoLibreListing.execute(input, context.actor),
      ),
  }),
];
