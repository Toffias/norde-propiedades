import { createHash, timingSafeEqual } from 'node:crypto';

import { createMcpHandler } from '@modelcontextprotocol/server';
import type { Actor } from '@norde/core/shared';

import { clientIp, createRejectionLimiter } from '../../lib/request-guards';
import { buildMcpServer, type McpLogger } from './server';
import type { McpTool, McpUseCases } from './tool';

// El endpoint HTTP del MCP (ADR 0057): token Bearer, cupo de rechazos por IP y un servidor sin
// sesión por pedido, que actúa como el usuario configurado.

/** Por qué no se pudo resolver al usuario del MCP. */
export type McpActorProblem = 'UserNotFound' | 'UserSuspended';

export interface McpEndpointLogger extends McpLogger {
  warn(object: Record<string, unknown>, message: string): void;
}

export interface McpEndpointOptions {
  readonly token: string;
  readonly rejectedPerMinute: number;
  readonly tools: readonly McpTool[];
  /** El `Actor` del usuario configurado, con sus permisos de hoy (se resuelve en cada pedido). */
  readonly resolveActor: () => Promise<
    | { readonly ok: true; readonly actor: Actor }
    | { readonly ok: false; readonly problem: McpActorProblem }
  >;
  readonly useCases: () => McpUseCases;
  readonly logger: McpEndpointLogger;
  readonly now: () => number;
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/** Compara en tiempo constante (sobre los hash: así no depende del largo). */
export function bearerMatches(header: string | null, token: string): boolean {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header ?? '');
  const received = match?.[1];
  if (received === undefined) return false;
  return timingSafeEqual(digest(received), digest(token));
}

function jsonError(status: number, message: string, headers?: Record<string, string>): Response {
  return Response.json({ error: message }, { status, ...(headers ? { headers } : {}) });
}

export function createMcpEndpoint(options: McpEndpointOptions) {
  const rejections = createRejectionLimiter(options.rejectedPerMinute, options.now);

  return async function handle(request: Request): Promise<Response> {
    const ip = clientIp(request);
    if (rejections.blocked(ip)) return jsonError(429, 'too many requests');

    if (!bearerMatches(request.headers.get('authorization'), options.token)) {
      rejections.record(ip);
      options.logger.warn({ component: 'mcp' }, 'MCP request with an invalid token');
      return jsonError(401, 'unauthorized', { 'WWW-Authenticate': 'Bearer' });
    }

    const resolved = await options.resolveActor();
    if (!resolved.ok) {
      options.logger.warn({ component: 'mcp', problem: resolved.problem }, 'MCP user unavailable');
      return jsonError(403, 'forbidden');
    }

    const context = { useCases: options.useCases(), actor: resolved.actor };
    const handler = createMcpHandler(() => buildMcpServer(options.tools, context, options.logger), {
      // Las tools no emiten notificaciones: la respuesta es un JSON entero (no un stream) y el
      // handler se puede cerrar después.
      onerror: (error) => {
        options.logger.warn({ component: 'mcp', err: error }, 'MCP request rejected');
      },
    });
    try {
      return await handler.fetch(request);
    } finally {
      await handler.close();
    }
  };
}
