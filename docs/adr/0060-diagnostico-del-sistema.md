# ADR 0060: Diagnóstico del sistema por MCP

- **Estado**: aceptada
- **Fecha**: 2026-12-10

## Contexto

Ezequiel quiere diagnosticar los errores de la app desde su agente, por el servidor MCP del panel (ADR 0057), sin entrar al VPS. Los logs de la app (pino) salen por stdout del proceso y no quedan en la base. Lo que sí queda en la base cuando algo falla:

- el **outbox** (`core.outbox`): los eventos de dominio que no se pudieron pasar a pg-boss guardan `attempts` y `last_error`;
- los **jobs de pg-boss** (`pgboss.job`): los que se quedan sin reintentos quedan en estado `failed`, con el error en `output`, hasta que pg-boss los purga (14 días);
- lo que ya tiene pantalla: los procesos en segundo plano (campana), las publicaciones con error (`portal_listings.last_error`) y los logs de IA (ADR 0058).

## Decisión

- Se lee **solo lo que está en la base**. No se guardan los logs de la app en una tabla nueva.
- Tres consultas nuevas en `reporting` (`GetSystemHealth`, `ListFailedJobs`, `ListOutboxFailures`) sobre un puerto `SystemHealthQuery`, implementado en infra con SQL sobre `core.outbox` y `pgboss.job`. Si el esquema de pg-boss todavía no existe, los jobs vuelven vacíos (`JobsNotStarted`) en vez de fallar.
- **Permiso nuevo** `system-health:read` ("Diagnóstico del sistema"), que la migración `0077` le da al rol Administrador (`system-health:*`).
- **Datos personales**: no se devuelven los datos de los jobs ni el payload de los eventos. El error se enmascara en el dominio (`redactDiagnosticText`: emails y números de 7 dígitos o más, salvo fechas ISO) y se recorta a 1.000 caracteres.
- El MCP suma, además, tools de **portales** (publicar, pausar, reanudar, dar de baja, resincronizar, cambiar tipo o plan, vincular avisos, créditos, paquetes, estadísticas, difusión y alertas), de **diagnóstico** (las tres consultas, la campana de procesos y los logs de IA) y de **configuración** de solo lectura (Mi empresa, configuración de propiedades, códigos de referencia, usuarios y sus permisos, roles, sucursales y equipos). Todas llaman casos de uso existentes, con sus permisos.
- Conectar y desconectar cuentas de portales no está en el MCP: es un flujo OAuth del panel y desconectar la cuenta real corta la difusión.

## Excepción a la regla de listados

La regla pide un índice para cada filtro y orden ofrecido. `pgboss.job` es de la librería: no tiene índice por estado y **no se le agregan** (chocaría con las migraciones de pg-boss al actualizarla). Se acepta recorrer la ventana pedida porque:

- pg-boss purga los jobs terminados por retención, así que la tabla es chica;
- la ventana tiene tope (14 días, `hours`) y la lista es paginada con `pageSize` máximo 50;
- el resumen por cola tiene tope de 200 colas.

Las consultas sobre `core.outbox` usan los índices parciales que ya tiene (`outbox_pending_idx`).

## Alternativas descartadas

- **Guardar los errores del logger en la base** (tabla con retención): daría el stack de cualquier error inesperado, pero suma escritura en cada error, una migración de esquema y otra superficie con datos personales. Se puede sumar después si lo que hay en la base no alcanza.
- **Índice propio en `pgboss.job`**: ver la excepción.
- **Reusar `ai-monitoring:read`**: es otro tema; un permiso propio deja dar uno sin el otro.

## Consecuencias

- El usuario del MCP (`MCP_ACTOR_USER_ID`) necesita `system-health:read` para estas tools; el Administrador lo tiene después de la migración.
- Un error que solo está en stdout (por ejemplo, una excepción de una Server Action) no se ve desde el MCP: hay que ir a los logs del servidor.
- Si pg-boss cambia el esquema de `job` en una versión nueva, el test de integración no lo detecta (usa una tabla con la misma forma): al actualizar pg-boss hay que revisar `DrizzleSystemHealthQuery`.
