import type { McpTool } from '../tool';
import { CLIENT_TOOLS } from './client-tools';
import { DEVELOPMENT_TOOLS } from './development-tools';
import { PORTAL_TOOLS } from './portal-tools';
import { PROPERTY_TOOLS } from './property-tools';

/** Todas las tools del MCP: propiedades, emprendimientos, contactos y diagnóstico de portales (ADR 0057). */
export const MCP_TOOLS: readonly McpTool[] = [
  ...PROPERTY_TOOLS,
  ...DEVELOPMENT_TOOLS,
  ...CLIENT_TOOLS,
  ...PORTAL_TOOLS,
];
