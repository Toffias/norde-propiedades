import { loadEnv } from './config/env';
import { createLogger, ErrorLogSlot } from './config/logger';
import { initSentry } from './config/sentry';
import { createContainer } from './container';
import { buildServer } from './http/server';

const env = loadEnv();
// Antes de crear el servidor: la integración de Fastify del SDK engancha cada instancia nueva y
// manda sus errores 5xx.
initSentry(env);
const errorLog = new ErrorLogSlot();
const logger = createLogger(env, errorLog);
const container = createContainer(env, logger);
// Desde acá, los errores también quedan en "Logs de errores" del panel (ADR 0061).
errorLog.connect(container.errorLogSink);
const server = buildServer({
  logger,
  healthCheck: container.healthCheck,
  whatsapp: container.whatsapp?.webhook,
  webChat: container.webChat,
});

await server.listen({ host: env.HOST, port: env.PORT });
await container.reportLimits();
logger.info(
  {
    model: env.OPENAI_MODEL,
    whatsapp: container.whatsapp !== undefined,
    webChat: container.webChat !== undefined,
  },
  'Norde agent ready',
);

let shuttingDown = false;

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutting down');

  try {
    // Primero se deja de aceptar tráfico; después se drenan los turnos.
    await server.close();
    await container.close();
    process.exit(0);
  } catch (error) {
    logger.error({ err: error }, 'error during shutdown');
    process.exit(1);
  }
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, (received) => void shutdown(received));
}
