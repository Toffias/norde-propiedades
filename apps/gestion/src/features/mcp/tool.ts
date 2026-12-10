import { err, type Actor, type Result } from '@norde/core/shared';
import type { z } from 'zod';

import type { ClientsUseCases, Container, PropertiesUseCases } from '../../container';

/** Los casos de uso que exponen las tools del MCP (ADR 0057). */
export interface McpUseCases {
  readonly properties: PropertiesUseCases;
  readonly clients: ClientsUseCases;
  readonly search: Container['search'];
  /** Sin `PORTALS_ENABLED`, no hay portales. */
  readonly portals: Container['portals'];
  /** Difusión, alertas de portales y estadísticas. */
  readonly reporting: Container['reporting'];
  /** Diagnóstico: outbox, jobs, procesos en segundo plano y logs de IA (ADR 0060). */
  readonly systemHealth: Container['systemHealth'];
  readonly backgroundTasks: Container['backgroundTasks'];
  readonly aiMonitoring: Container['aiMonitoring'];
  /** Configuración: Mi empresa y la organización (solo lectura). */
  readonly settings: Container['settings'];
  readonly identity: Container['identity'];
}

/** Lo que recibe cada tool: los casos de uso y el usuario en cuyo nombre actúa el MCP. */
export interface McpToolContext {
  readonly useCases: McpUseCases;
  readonly actor: Actor;
}

/** Todo error esperado de un caso de uso es una unión discriminada por `type`. */
export interface ExpectedToolError {
  readonly type: string;
}

export type ToolOutcome = Result<unknown, ExpectedToolError>;

/**
 * Una tool del MCP: un caso de uso del core con su contract Zod. Sin lógica propia: valida con el
 * contract y llama **un** caso de uso, como una Server Action.
 */
export interface McpTool {
  /** En inglés y snake_case: `update_property_description`. */
  readonly name: string;
  readonly title: string;
  /** Para el modelo, en español: qué hace y cuándo usarla. */
  readonly description: string;
  readonly input: z.ZodType;
  /** Solo lee: el cliente puede llamarla sin pedir confirmación. */
  readonly readOnly: boolean;
  /** Borra o reemplaza datos (baja lógica incluida): el cliente debería confirmar. */
  readonly destructive: boolean;
  readonly run: (input: unknown, context: McpToolContext) => Promise<ToolOutcome>;
}

interface ToolDefinition<S extends z.ZodType> {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly input: S;
  readonly readOnly?: boolean;
  readonly destructive?: boolean;
  readonly run: (input: z.output<S>, context: McpToolContext) => Promise<ToolOutcome>;
}

/** El input no cumple el contract (el SDK ya lo validó; esto cubre una llamada directa). */
export const INVALID_TOOL_INPUT = { type: 'InvalidInput' } as const;

/**
 * Arma una tool con el input tipado por su contract. Vuelve a validar con el contract: así `run`
 * recibe el output de Zod (montos en centavos, defaults aplicados) sin castear.
 */
export function defineTool<S extends z.ZodType>(definition: ToolDefinition<S>): McpTool {
  const readOnly = definition.readOnly ?? false;
  return {
    name: definition.name,
    title: definition.title,
    description: definition.description,
    input: definition.input,
    readOnly,
    destructive: !readOnly && (definition.destructive ?? false),
    async run(input, context) {
      const parsed = definition.input.safeParse(input);
      if (!parsed.success) return err(INVALID_TOOL_INPUT);
      return definition.run(parsed.data, context);
    },
  };
}
