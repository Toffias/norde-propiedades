# ADR 0059: Circuito de oportunidades, plazos por estado y mapeador de estados

- **Estado**: aceptada
- **Fecha**: 2026-12-07
- **Relacionada con**: ADR 0013 (estados editables con categoría fija), ADR 0043 (notificaciones del panel), #272.

## Contexto

Norde trabaja las consultas con un circuito corto: el administrador asigna la consulta a un asesor, que la lleva de **Pendiente contactar** a **Contactado**, después a **Interesado** y a **Visita agendada**, o la cierra como **No interesado**. Los estados de fábrica (ADR 0013) eran los de Tokko: Nuevo, Contactado, Visitando, Negociando, Ganada, Perdida y Aplica a otra inmobiliaria. Norde pidió (#272):

- Usar solo los cinco estados del circuito. Los que vienen de Tokko se pasan a uno de esos con un mapeador que maneja el administrador (Negociando → Contactado, Aplica a otra → Interesado, Ganada → Interesado).
- Un **plazo por estado**, configurable (de fábrica: 24 h para contactar, 48 h para decidir el interés y 24 h para agendar la visita). Al vencer, se avisa **solo al asesor** asignado.
- Que la campana se abra sola la primera vez del día.

## Decisión

- **Una categoría nueva, `interested`**, entre contactado y visitando. Las categorías del circuito (`CIRCUIT_STATUSES`: nueva, contactado, interesado, visitando, perdida) conservan siempre un estado activo. Negociando, ganada y aplica a otra **siguen en el dominio** (Tokko, reportes, reglas viejas), pero pueden quedar sin estados activos. No interesado es la categoría `lost`: se llega cerrando con un motivo, como antes.
- **Plazo por estado** (`opportunity_stages.response_hours`, de 1 a 720 horas; vacío, sin plazo). Solo los estados abiertos lo tienen. Corre desde lo último entre el cambio de estado y la asignación (`opportunities.assigned_at`), así que reasignar o mover la oportunidad lo reinicia.
- **Vencimientos con un job** (`clients.flag-overdue-opportunities`, cada 15 minutos, actor de sistema con `opportunities:flag-overdue`). Una consulta con índice parcial (`opportunities_deadline_idx`) trae las vencidas sin marcar, y cada una se marca (`overdue_at`), se audita (`opportunity.overdue`) y publica `clients.opportunity_overdue`. La suscripción de notificaciones avisa al asesor (`opportunity.overdue`). Se marca una sola vez por estado y por asignación: cambiar de estado o de asesor limpia la marca.
- **Retirar un estado** con el mapeador (`RetireOpportunityStage`): se desactiva, guarda a qué estado se pasa (`replaced_by_id`) y sus oportunidades se mueven con una **acción masiva** nueva, `remap`, que corre como job (aparece en Procesos de la campana). El remapeo no valida transiciones y reabre las cerradas, porque mapear Ganada a Interesado es justamente eso. Requiere `settings:update`.
- **Estados de Tokko**: la configuración de oportunidades guarda una lista `nombre → estado` (`opportunity_settings.tokko_states`, hasta 30). La importación usa ese estado; si el estado apunta a uno retirado, usa su reemplazo. Un nombre que no está en la lista es un problema de la fila (`unmapped_state`). Si se elige "Cerrada", decide el motivo de Tokko, como antes. El plazo de lo importado corre desde la importación.
- **Campana**: se abre sola en Avisos la primera vez del día (Buenos Aires) si hay avisos sin leer. El día se guarda en el navegador (`localStorage`): no hace falta guardarlo en la base para tres usuarios.
- **Migración `0070`**: renombra los estados de fábrica solo si conservan el nombre original, agrega Interesado, reordena, pone los plazos de fábrica, completa `assigned_at` y marca **sin avisar** las que ya están vencidas, para que el despliegue no dispare una ola de avisos.

## Consecuencias

- El tablero y la lista muestran el badge **Vencida** en las oportunidades abiertas marcadas.
- Una instancia vieja de la app que lea un estado `interested` falla al parsearlo: entre la migración y el reinicio puede haber errores en las pantallas de oportunidades. Se despliega la app junto con la migración.
- Los reportes que agrupan por categoría ven una categoría más.
- Los estados retirados no se borran: un administrador puede reactivarlos, y eso borra su reemplazo.
