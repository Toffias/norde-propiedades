import { McpServer, type CallToolResult } from '@modelcontextprotocol/server';

import type { McpTool, McpToolContext, ToolOutcome } from './tool';
import { toolInputSchema } from './tool-schema';

// Servidor MCP del panel (ADR 0057): cada tool es un caso de uso del core, ejecutado como el
// usuario configurado. Sin lógica de negocio: valida, llama y serializa el `Result`.

export const MCP_SERVER_NAME = 'norde-gestion';

const INSTRUCTIONS = `Panel de gestión de Norde Propiedades (inmobiliaria). Las tools leen y editan propiedades, emprendimientos y contactos, publican en portales (MercadoLibre y Zonaprop), muestran el diagnóstico del sistema y la configuración, con los permisos del usuario configurado. Cada cambio queda en el historial a su nombre.
- Para diagnosticar un error: empezá por get_system_health y seguí con list_failed_jobs, list_outbox_failures, list_background_tasks o los logs de IA. Para un aviso, get_property_listings (status y lastError) y diagnose_portal_listings (MercadoLibre) o diagnose_zonaprop (Zonaprop: aviso, estado, calidad, mensajes y cuenta). Con Zonaprop en sandbox (environment en list_portal_accounts), sus avisos no se ven en zonaprop.com.ar: verificalos con diagnose_zonaprop.
- Publicar, pausar, dar de baja o resincronizar en un portal se procesa en segundo plano y puede consumir créditos: confirmalo con el usuario y después leé el estado con get_property_listings.
- Buscá primero (search_*, find_*_by_code, global_search) y usá los IDs que devuelven; nunca inventes IDs.
- Las tools de edición de una sección reemplazan la sección entera: leé la ficha (get_*) y mandá todos los valores, cambiando solo lo pedido.
- Los montos se mandan como texto en unidades ("150000") y se devuelven en centavos (priceCents: "15000000" son 150.000).
- Los listados son paginados (page, pageSize): pedí la página siguiente si hace falta.
- Un error esperado vuelve como { "error": { "type": ... } }: explicáselo al usuario en vez de reintentar a ciegas.`;

/** Logger mínimo: el de la app (pino) lo cumple. */
export interface McpLogger {
  error(object: Record<string, unknown>, message: string): void;
}

/** JSON de los DTOs del core: los centavos (`bigint`) van como texto. */
export function toJson(value: unknown): string {
  return JSON.stringify(
    value,
    (_key, current: unknown) => (typeof current === 'bigint' ? current.toString() : current),
    2,
  );
}

/** El `Result` de un caso de uso como resultado de tool: `Err` es un error esperado (`isError`). */
export function toToolResult(outcome: ToolOutcome): CallToolResult {
  if (outcome.isErr()) {
    return { isError: true, content: [{ type: 'text', text: toJson({ error: outcome.error }) }] };
  }
  const text = outcome.value === undefined ? toJson({ ok: true }) : toJson(outcome.value);
  return { content: [{ type: 'text', text }] };
}

const UNEXPECTED: CallToolResult = {
  isError: true,
  content: [{ type: 'text', text: toJson({ error: { type: 'Unexpected' } }) }],
};

/** Un servidor por pedido (el endpoint no guarda sesión): registra las tools con el contexto. */
export function buildMcpServer(
  tools: readonly McpTool[],
  context: McpToolContext,
  logger: McpLogger,
): McpServer {
  const server = new McpServer(
    { name: MCP_SERVER_NAME, version: '1.0.0' },
    { instructions: INSTRUCTIONS },
  );
  for (const tool of tools) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: toolInputSchema(tool.input),
        annotations: {
          title: tool.title,
          readOnlyHint: tool.readOnly,
          destructiveHint: tool.destructive,
          openWorldHint: false,
        },
      },
      async (input) => {
        try {
          return toToolResult(await tool.run(input, context));
        } catch (error) {
          // Inesperado: se loguea sin el input (puede tener datos personales) y el cliente ve un
          // error genérico.
          logger.error({ err: error, tool: tool.name }, 'MCP tool failed');
          return UNEXPECTED;
        }
      },
    );
  }
  return server;
}
