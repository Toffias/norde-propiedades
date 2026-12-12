import { ListAiLimitHitsQuerySchema } from '@norde/core/conversations/contracts';
import {
  GetErrorLogQuerySchema,
  ListBackgroundTasksQuerySchema,
  ListErrorLogsQuerySchema,
  ListFailedJobsQuerySchema,
  ListOutboxFailuresQuerySchema,
} from '@norde/core/reporting/contracts';
import { z } from 'zod';

import { defineTool, type McpTool } from '../tool';

// Diagnóstico (ADR 0060): lo que queda en la base cuando algo falla, incluidos los errores que
// loguean las apps (ADR 0061). Todo es de solo lectura y enmascara los datos personales.

const NoInputSchema = z.object({});

export const DIAGNOSTIC_TOOLS: readonly McpTool[] = [
  defineTool({
    name: 'get_system_health',
    title: 'Estado del sistema',
    description:
      'Punto de partida para diagnosticar: los eventos de dominio que esperan pasar a una cola (outbox: pendientes, con error y el más viejo; si el más viejo es de hace minutos, el relay no corre) y, por cola de pg-boss, cuántos jobs se crearon, reintentan, corren, terminaron o fallaron en las últimas 24 horas. Seguí con list_failed_jobs o list_outbox_failures. Necesita el permiso de diagnóstico del sistema.',
    input: NoInputSchema,
    readOnly: true,
    run: (_input, { useCases, actor }) => useCases.systemHealth.summary.execute({}, actor),
  }),
  defineTool({
    name: 'list_failed_jobs',
    title: 'Jobs fallidos',
    description:
      'Los jobs de pg-boss que se quedaron sin reintentos (envío de mails, sincronización con portales, fotos, importaciones, notificaciones…), los más recientes primero: cola, reintentos, fechas, el error (con teléfonos y emails enmascarados) y el evento que lo originó. Filtrá por queue (el nombre que muestra get_system_health) y por las últimas hours horas (hasta 14 días, lo que guarda pg-boss). Paginado.',
    input: ListFailedJobsQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.systemHealth.listFailedJobs.execute(input, actor),
  }),
  defineTool({
    name: 'list_outbox_failures',
    title: 'Eventos que no llegaron a la cola',
    description:
      'Los eventos de dominio que fallaron al pasar a pg-boss y siguen pendientes: tipo de evento, entidad, intentos, próximo reintento y el error (enmascarado). Sin el contenido del evento. Paginado.',
    input: ListOutboxFailuresQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) =>
      useCases.systemHealth.listOutboxFailures.execute(input, actor),
  }),
  defineTool({
    name: 'list_error_logs',
    title: 'Logs de errores',
    description:
      'Los errores que loguearon el panel (gestion), el agente (agent) y el sitio (web) en los últimos 30 días, los más recientes primero: app, nivel (error o fatal), mensaje y error, enmascarados. Filtrá por app, level y fechas from/to (AAAA-MM-DD, Buenos Aires). Para el stack y el contexto, seguí con get_error_log. Paginado.',
    input: ListErrorLogsQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.systemHealth.listErrorLogs.execute(input, actor),
  }),
  defineTool({
    name: 'get_error_log',
    title: 'Detalle de un error',
    description:
      'Un error de list_error_logs con su stack y su contexto (ruta, cola, componente), enmascarados.',
    input: GetErrorLogQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.systemHealth.getErrorLog.execute(input, actor),
  }),
  defineTool({
    name: 'list_background_tasks',
    title: 'Procesos en segundo plano',
    description:
      'La campana de procesos del panel: importaciones, fotos, PDF, acciones masivas, reasignaciones y publicaciones en portales, en curso o terminados en la última semana, con su progreso, los problemas y por qué fallaron. scope "mine" son los del usuario; "all" los de todos y los del sistema (con permiso). Paginado.',
    input: ListBackgroundTasksQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.backgroundTasks.list.execute(input, actor),
  }),
  defineTool({
    name: 'get_ai_monitoring_summary',
    title: 'Logs de IA: resumen',
    description:
      'La pantalla Logs de IA: el consumo del agente (costo en USD, turnos, turnos fallidos, transcripciones, mensajes salientes) y cada tope de uso con su variable de entorno, su valor y cuántas veces se alcanzó en 24 horas y 7 días.',
    input: NoInputSchema,
    readOnly: true,
    run: (_input, { useCases, actor }) => useCases.aiMonitoring.summary.execute(actor),
  }),
  defineTool({
    name: 'list_ai_limit_hits',
    title: 'Logs de IA: topes alcanzados',
    description:
      'Los topes del agente de IA que se alcanzaron, de a una fila por tope, sujeto y hora, los más recientes primero: canal, conversación, contacto enmascarado y cuántas veces. Paginado.',
    input: ListAiLimitHitsQuerySchema,
    readOnly: true,
    run: (input, { useCases, actor }) => useCases.aiMonitoring.listHits.execute(input, actor),
  }),
];
