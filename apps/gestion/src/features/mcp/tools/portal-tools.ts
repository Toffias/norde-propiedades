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
      'Solo lectura: cómo ve MercadoLibre hasta 5 avisos de la cuenta conectada (estado, sub_status, tags, tipo, fechas, atributos, tamaños de fotos y última moderación) y todos los paquetes de la cuenta. Usala para entender por qué ML cierra o pausa un aviso, comparándolo con uno que sigue activo. No modifica nada. Necesita permiso para administrar portales.',
    input: DiagnosePortalListingsInputSchema,
    readOnly: true,
    run: async (input, { useCases, actor }) =>
      useCases.portals
        ? useCases.portals.diagnoseListings.execute(input, actor)
        : err(PORTALS_DISABLED),
  }),
];
