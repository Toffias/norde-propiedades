import type { McpTool } from '../tool';
import { CLIENT_TOOLS } from './client-tools';
import { DEVELOPMENT_TOOLS } from './development-tools';
import { DIAGNOSTIC_TOOLS } from './diagnostic-tools';
import { PORTAL_TOOLS } from './portal-tools';
import { PROPERTY_TOOLS } from './property-tools';
import { SETTINGS_TOOLS } from './settings-tools';

/**
 * Todas las tools del MCP (ADR 0057): propiedades, emprendimientos, contactos, portales,
 * diagnóstico (ADR 0060) y configuración.
 */
export const MCP_TOOLS: readonly McpTool[] = [
  ...PROPERTY_TOOLS,
  ...DEVELOPMENT_TOOLS,
  ...CLIENT_TOOLS,
  ...PORTAL_TOOLS,
  ...DIAGNOSTIC_TOOLS,
  ...SETTINGS_TOOLS,
];

/** Las tools de funciones que van detrás de un flag. */
const DEVELOPMENT_CHANCES_TOOLS = new Set(['update_development_chances']);

/** Las tools que expone el MCP: sin las de las funciones apagadas. */
export function enabledMcpTools(features: { readonly developmentChances: boolean }) {
  return MCP_TOOLS.filter(
    (tool) => features.developmentChances || !DEVELOPMENT_CHANCES_TOOLS.has(tool.name),
  );
}
