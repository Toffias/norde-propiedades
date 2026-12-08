import { Actor } from '@norde/core/shared';

import { getEnv } from '../../../config/env';
import { getLogger } from '../../../config/logger';
import { getContainer } from '../../../container';
import { createMcpEndpoint } from '../../../features/mcp/mcp-endpoint';
import { enabledMcpTools } from '../../../features/mcp/tools/all-tools';

// Servidor MCP del panel (ADR 0057): Claude (u otro cliente MCP) lee y edita propiedades,
// emprendimientos y contactos como el usuario de MCP_ACTOR_USER_ID.

/** Solo puede resolver la sesión del usuario configurado: no ejecuta nada en nombre de nadie. */
const MCP_AUTH_ACTOR = Actor.system('auth', ['sessions:resolve']);

let endpoint: ((request: Request) => Promise<Response>) | undefined;

/** Se arma al primer pedido (no en build) y se reutiliza: el cupo de rechazos vive en el proceso. */
function mcpEndpoint(
  token: string,
  userId: string,
  rejectedPerMinute: number,
  developmentChances: boolean,
) {
  endpoint ??= createMcpEndpoint({
    token,
    rejectedPerMinute,
    tools: enabledMcpTools({ developmentChances }),
    async resolveActor() {
      const container = getContainer();
      const result = await container.resolveSessionActor.execute(
        { userId, correlationId: container.ids.next() },
        MCP_AUTH_ACTOR,
      );
      if (result.isOk()) return { ok: true, actor: result.value.actor };
      switch (result.error.type) {
        case 'UserNotFound':
        case 'UserSuspended':
          return { ok: false, problem: result.error.type };
        case 'Forbidden':
          // El actor de auth siempre tiene el permiso: si no lo tiene, es un bug.
          throw new Error('The MCP auth actor is not allowed to resolve sessions');
      }
    },
    useCases: () => getContainer(),
    logger: getLogger().child({ component: 'mcp' }),
    now: () => Date.now(),
  });
  return endpoint;
}

async function handle(request: Request): Promise<Response> {
  const env = getEnv();
  // Sin token configurado, el endpoint no se expone.
  if (!env.MCP_API_TOKEN || !env.MCP_ACTOR_USER_ID) {
    return Response.json({ error: 'not found' }, { status: 404 });
  }
  return mcpEndpoint(
    env.MCP_API_TOKEN,
    env.MCP_ACTOR_USER_ID,
    env.MCP_REJECTED_PER_MINUTE,
    env.DEVELOPMENT_CHANCES_ENABLED,
  )(request);
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;
