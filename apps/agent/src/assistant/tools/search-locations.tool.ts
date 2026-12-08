import { defineTool } from '@norde/agent-kit';
import { z } from 'zod';

import type { CustomerTurnContext } from '../turn-context';

import { UnexpectedToolError, type AssistantToolDeps } from './tool-deps';

const Parameters = z.object({
  name: z
    .string()
    .min(2)
    .max(80)
    .describe(
      'Nombre del barrio, localidad o partido, sin aclaraciones, ej. "Mataderos", "Vicente López"',
    ),
});

/** Pocas: el modelo elige entre homónimos, no recorre el catálogo. */
const MAX_LOCATIONS = 8;

/**
 * Busca la zona que pidió el cliente en el catálogo de ubicaciones de Norde, para guardar su
 * búsqueda con la ubicación correcta al registrarlo (`register_client`).
 */
export function searchLocationsTool(deps: AssistantToolDeps) {
  return defineTool<CustomerTurnContext, typeof Parameters>({
    name: 'search_locations',
    description:
      'Busca un barrio, localidad o partido en el catálogo de ubicaciones de Norde y devuelve sus ids. Usala antes de register_client cuando el cliente dijo en qué zona busca, para pasar los ids en locationIds.',
    parameters: Parameters,
    execute: async (args) => {
      const result = await deps.searchLocations.execute(
        { q: args.name, page: 1, pageSize: MAX_LOCATIONS },
        deps.actor,
      );
      if (result.isErr()) {
        if (result.error.type === 'Forbidden') {
          throw new UnexpectedToolError('search_locations', 'forbidden');
        }
        return { error: 'Búsqueda inválida', details: result.error.issues };
      }
      return {
        total: result.value.total,
        // "place" distingue homónimos: "San Isidro" partido o barrio de otra localidad.
        items: result.value.items.map((location) => ({
          id: location.id,
          name: location.name,
          kind: location.kind,
          place: location.place,
        })),
      };
    },
  });
}
