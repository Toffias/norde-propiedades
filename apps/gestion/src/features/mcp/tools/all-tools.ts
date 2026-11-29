import type { McpTool } from '../tool';
import { CLIENT_TOOLS } from './client-tools';
import { DEVELOPMENT_TOOLS } from './development-tools';
import { PROPERTY_TOOLS } from './property-tools';

/** Todas las tools del MCP, primera etapa: propiedades, emprendimientos y contactos (ADR 0057). */
export const MCP_TOOLS: readonly McpTool[] = [
  ...PROPERTY_TOOLS,
  ...DEVELOPMENT_TOOLS,
  ...CLIENT_TOOLS,
];
