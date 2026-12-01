# ADR 0058: Logs de IA: consumo y topes del agente en el panel

- **Estado**: aceptada
- **Fecha**: 2026-12-01
- **Relacionada con**: ADR 0037 (chat del sitio), ADR 0043 (telemetría sin auditoría), ADR 0046 y ADR 0056 (tope de gasto del agente).

## Contexto

El agente de IA (WhatsApp y chat del sitio) tiene varios topes, cada uno configurado con una variable de entorno de `apps/agent` o de `apps/web`: gasto diario en OpenAI, fallas seguidas (breaker), mensajes por contacto, envíos diarios por canal y mensajes por IP del chat. Cuando uno se alcanza, alguien se queda sin respuesta, y hasta ahora eso solo quedaba en el log del proceso. El presupuesto vive en memoria y los topes por IP viven en la memoria de `apps/web`, así que desde el panel no había forma de enterarse.

El usuario pidió (2026-12-01) una pantalla de administrador para ver quién está llegando a un tope y con qué variable, y así subirla cuando haga falta. Eligió ver también el consumo (gasto y envíos contra sus topes), incluir los topes por IP del sitio y **no** avisar en la campana.

## Decisión

- **Vive en el módulo `conversations`**, no en uno nuevo: los topes son de las conversaciones del agente, y el listado necesita la conversación (teléfono y contacto) sin cruzar módulos.
- **Tres tablas nuevas** (migración `0067`):
  - `ai_limit_hits`: cada vez que un tope frenó una respuesta, **agrupado por tope, sujeto y hora**, con la cantidad de veces (`hits`), la primera y la última. Así un contacto insistente o un ataque al chat no llenan la tabla. El sujeto es la conversación (topes por contacto, breaker y presupuesto), el IP enmascarado del visitante (topes por IP) o nadie (topes de todo el canal).
  - `ai_usage`: el gasto estimado de cada turno del agente (también los fallidos) y de cada transcripción, en millonésimas de dólar, con los tokens.
  - `ai_limit_settings`: los valores con que arrancó cada app (`agent`, `web`). El panel no lee el `.env` de otra app: cada una los informa al arrancar (el agente) o con el primer mensaje del chat (la web).
- **Quién registra qué**:
  - Los topes por contacto y por canal los registra `ReceiveInboundMessages` en la misma transacción en que decide no responder.
  - El presupuesto y el breaker los registra el agente (`RecordAiLimitHit`). El consumo, con `RecordAiUsage`.
  - Los topes por IP los registra `apps/web` con el IP **enmascarado** (`190.12.34.x`), que alcanza para ver si el proxy no pasa el IP real.
  - Si el registro falla, se loguea y el agente sigue respondiendo: el monitoreo no puede dejar a nadie sin respuesta.
- **Es telemetría: no se audita** (igual que las notificaciones, ADR 0043). No tiene ficha ni historial, y cada turno sería una fila de `audit_log` que nadie consulta. Tampoco lleva `created_by` ni `updated_by`: lo escribe siempre el sistema.
- **Supresión**: las filas de `ai_limit_hits` atadas a una conversación se borran con ella (`on delete cascade`). `ai_usage` y `ai_limit_settings` no guardan datos personales.
- **Permisos**: `ai-monitoring:read` (catálogo, grupo Configuración; la migración se lo da al rol Administrador) para la pantalla, y `ai-monitoring:record` para los actores de sistema del agente y de la web (no se asigna a usuarios).
- **Pantalla**: Mi empresa → Agente de IA → Logs de IA (`/mi-empresa/logs-ia`). Arriba, el gasto, los turnos y los envíos de las últimas 24 h contra sus topes; después, cada tope con su variable, su valor vigente y cuántas veces se alcanzó en 24 h y en 7 días; abajo, la grilla paginada de topes alcanzados, filtrable por tope.

## Consecuencias

- Cada turno del agente suma una escritura (`ai_usage`). Con ~100 consultas por día son unas mil filas diarias; no se purgan por ahora.
- El presupuesto sigue en memoria (ADR 0056): un reinicio lo pone en cero, aunque el panel siga mostrando el gasto de las últimas 24 h desde `ai_usage`. Persistir el presupuesto a partir de esa tabla queda pendiente.
- Para cambiar un tope se sigue editando el `.env` de la app y reiniciándola; la pantalla solo muestra.
