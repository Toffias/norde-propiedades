import { DiagnosePortalListingsInputSchema } from '@norde/core/portals/contracts';
import { err } from '@norde/core/shared';

import { defineTool, type McpTool } from '../tool';

// Portales (#14): soporte de solo lectura para entender qué hace MercadoLibre con los avisos.

/** El panel corre sin portales (`PORTALS_ENABLED` apagado). */
const PORTALS_DISABLED = { type: 'PortalsDisabled' } as const;

export const PORTAL_TOOLS: readonly McpTool[] = [
  defineTool({
    name: 'diagnose_portal_listings',
    title: 'Diagnosticar avisos de MercadoLibre',
    description:
      'Solo lectura: cómo ve MercadoLibre hasta 5 avisos de la cuenta conectada (estado, sub_status, tags, tipo, fechas, atributos, tamaños y calidad de fotos, ubicación como la guardó ML (niveles y coordenadas, sin el texto de la dirección), forma de contacto `contact_shape` sin datos personales, largo de la descripción y última moderación, con `moderationRead` para saber si se pudo leer), todos los paquetes de la cuenta, el estado de la cuenta para publicar (`account`, sin datos personales) y otras lecturas de soporte con su status HTTP: por aviso (`probes`: infracciones, tipos de aviso disponibles, salud y acciones de salud) y por cuenta (`accountProbes`: aplicaciones con permiso sobre la cuenta, avisos de MercadoLibre al vendedor y cupo Plata). Usala para entender por qué ML cierra o pausa un aviso, comparándolo con uno que sigue activo. No modifica nada. Necesita permiso para administrar portales.',
    input: DiagnosePortalListingsInputSchema,
    readOnly: true,
    run: async (input, { useCases, actor }) =>
      useCases.portals
        ? useCases.portals.diagnoseListings.execute(input, actor)
        : err(PORTALS_DISABLED),
  }),
];
