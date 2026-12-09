// Procesos de producción bajo PM2 (docs/arquitectura.md §10, docs/deploy.md). Cada app lee su
// propio `.env` desde su carpeta. Deploy: `pm2 startOrReload ecosystem.config.cjs --update-env`.
//
// gestion corre el relay del outbox y los workers de pg-boss (ADR 0021): una sola instancia, en
// modo fork. El relay (`FOR UPDATE SKIP LOCKED`) y pg-boss toleran más de una, pero si algún día
// se escala, solo una lleva `JOBS_ENABLED=true` (el webhook de consultas limita por instancia).
//
// El VPS es compartido con otros proyectos y con los dos entornos de Norde (UAT y producción): los
// nombres llevan un prefijo por entorno y los puertos no chocan con los de las otras apps. El
// deploy los pasa en `NORDE_PM2_PREFIX`, `NORDE_WEB_PORT` y `NORDE_GESTION_PORT`; sin ellos, son
// los de UAT (`norde-*`, 3020 y 3021). El agente toma su puerto de `PORT` en su `.env`.
//
// Las tres escuchan solo en 127.0.0.1 (el agente, por `HOST` en su `.env`): se llega únicamente por
// nginx. Expuestas, se saltearía el TLS y, como el panel confía en `X-Forwarded-For`, un
// `X-Forwarded-For` falso anularía los límites de login y de los webhooks (#221).

/** Le da tiempo al cierre ordenado (jobs en curso, turnos del agente) antes del SIGKILL. */
const KILL_TIMEOUT_MS = 15_000;

/**
 * Node con el que corren las tres apps (el monorepo pide >= 24). El deploy lo pasa en
 * `NORDE_NODE_BIN` cuando el Node del sistema es otro; si no, se usa el `node` del PATH.
 */
const NODE_BIN = process.env.NORDE_NODE_BIN || 'node';

/** Prefijo de los procesos del entorno: `norde` (UAT) o `norde-prod`. */
const PREFIX = process.env.NORDE_PM2_PREFIX || 'norde';
const WEB_PORT = process.env.NORDE_WEB_PORT || '3020';
const GESTION_PORT = process.env.NORDE_GESTION_PORT || '3021';

module.exports = {
  apps: [
    {
      name: `${PREFIX}-web`,
      cwd: 'apps/web',
      script: 'node_modules/next/dist/bin/next',
      args: `start --hostname 127.0.0.1 --port ${WEB_PORT}`,
      interpreter: NODE_BIN,
      exec_mode: 'fork',
      instances: 1,
      kill_timeout: KILL_TIMEOUT_MS,
      env: { NODE_ENV: 'production' },
    },
    {
      name: `${PREFIX}-gestion`,
      cwd: 'apps/gestion',
      script: 'node_modules/next/dist/bin/next',
      args: `start --hostname 127.0.0.1 --port ${GESTION_PORT}`,
      interpreter: NODE_BIN,
      exec_mode: 'fork',
      instances: 1,
      kill_timeout: KILL_TIMEOUT_MS,
      env: { NODE_ENV: 'production' },
    },
    {
      name: `${PREFIX}-agent`,
      cwd: 'apps/agent',
      script: 'src/main.ts',
      interpreter: NODE_BIN,
      interpreter_args: '--import tsx',
      exec_mode: 'fork',
      instances: 1,
      kill_timeout: KILL_TIMEOUT_MS,
      env: { NODE_ENV: 'production' },
    },
  ],
};
