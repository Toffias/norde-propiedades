# ADR 0061: Logs de errores en la base

- **Estado**: aceptada
- **Fecha**: 2026-12-12

## Contexto

El administrador quiere ver en el panel, en una tabla, todos los errores del sistema. Hasta ahora los errores inesperados de las tres apps (`gestion`, `agent`, `web`) solo salían por stdout (pino, `pm2 logs`) y a Sentry. El ADR 0060 leía lo que ya quedaba en la base (outbox y jobs de pg-boss) y descartó guardar los errores del logger "hasta que lo que hay en la base no alcance". No alcanza: una excepción de una Server Action, de un render, de un webhook o de una tool del agente no deja rastro en la base.

## Decisión

- **Tabla `core.error_logs`** (migración `0080`, solo expand): app, nivel, mensaje, tipo y mensaje del error, stack y contexto (`jsonb`). Índices por `occurred_at` (con el ID para desempatar), por app y por nivel, para los filtros y el orden de la grilla.
- **Qué se guarda**: todo lo que una app loguea con nivel `error` o `fatal`. Cada logger de pino suma un destino con `multistream` que recibe la línea **ya redactada** por pino (`redact`) y la manda a `createPinoErrorLogSink` (infra), que la traduce al input de `RecordErrorLog` (core, módulo `reporting`). `warn` e `info` no se guardan.
- **Datos personales** (Ley 25.326): además del `redact` de pino, el dominio (`redactErrorLog`) enmascara emails y números de 7 dígitos o más (teléfonos, DNI) en el mensaje, el error, el stack y cada valor del contexto, y recorta: mensaje y error a 1.000 caracteres, stack a 8.000, contexto a 30 claves, 3 niveles y 500 caracteres por valor.
- **Sin frenar a quien loguea**: el destino no espera ni lanza. Si guardar falla, avisa con `warn` (que no vuelve a entrar al destino: no hay bucle). Guarda como mucho 30 errores por minuto y por proceso; lo que pasa de ahí se descarta y se avisa con `warn` cuántos fueron.
- **Retención**: 30 días. La limpieza diaria de plataforma (`purgePlatformTables`, cron `platform.housekeeping`) los borra por lotes.
- **Registro técnico, no dato de negocio**: `RecordErrorLog` corre con un actor de sistema con `system-health:record`, no usa `UnitOfWork`, no publica eventos ni se audita (como `idempotency_keys`, ADR 0050).
- **Pantalla** `Mi empresa → Sistema → Logs de errores` (`/mi-empresa/logs-errores`): grilla paginada en la base, filtros por app, nivel y fechas, y el detalle (stack y contexto) en el panel lateral (`?panel=<id>`). Permiso `system-health:read`, el mismo del diagnóstico (ADR 0060): lo tiene el Administrador desde la migración `0077`. Solo lectura.
- **MCP**: las tools `list_error_logs` y `get_error_log` suman estos errores al diagnóstico del ADR 0060.
- **Conexión por app**:
  - `gestion` y `web` (Next): el destino vive en `globalThis` (`nordeErrorLogSink`), porque `instrumentation.ts` (que loguea los errores de los requests en `onRequestError`) y las rutas pueden cargar copias distintas de `config/logger.ts`. Lo conecta el container al crearse (y el runtime de jobs de `gestion`, que arranca antes del primer request). `web` ahora también loguea en `onRequestError`; antes esos errores iban solo a Sentry.
  - `agent`: `main.ts` crea un `ErrorLogSlot`, se lo pasa al logger y lo conecta con el destino del container. En desarrollo con consola (pino-pretty en otro hilo) no se conecta.

## Alternativas descartadas

- **Leer los logs de pm2 desde el panel**: depende del servidor y de la rotación de archivos, no se puede filtrar ni paginar en la base, y no está en UAT y producción por igual.
- **Leerlos de Sentry**: el plan gratuito retiene poco, no tiene los errores que no son excepciones (los `logger.error` de un `Result` fallido) y suma una integración con su API.
- **Hook `logMethod` de pino**: recibe los argumentos antes del `redact`; habría que repetir la redacción.
- **Guardar también `warn`**: mucho volumen (tokens inválidos, rate limits) para algo que no es una falla.

## Consecuencias

- Cada error suma un `insert` fuera de la transacción del request. Con el tope por minuto y el uso del panel (pocos usuarios), es despreciable.
- Un error que pasa antes de conectar el destino (al arrancar, antes de crear el container) queda solo en stdout.
- Si la base está caída, sus errores no se pueden guardar: quedan en stdout y en Sentry, como antes.
- Los errores del navegador (componentes cliente) no entran: siguen yendo solo a Sentry.
