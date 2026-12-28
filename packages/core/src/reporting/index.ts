// API pública del módulo reporting (`@norde/core/reporting`): estadísticas y reportes de lectura.

export * from './contracts';
export type {
  PropertyStatisticsQuery,
  StatisticsRange,
} from './application/ports/property-statistics-query';
export type { ReportingPropertyProfiles } from './application/ports/property-profiles';
export {
  GetPropertyStatistics,
  type GetPropertyStatisticsError,
} from './application/queries/get-property-statistics';
export { GetOwnerReport, type GetOwnerReportError } from './application/queries/get-owner-report';
export type { HomeScope, HomeVisibility } from './application/home-scope';
export type {
  AvailableDevelopmentRecord,
  AvailablePropertyRecord,
  ChannelCount,
  HomeDashboardQuery,
  HomeListRequest,
  PendingOpportunityRecord,
  PortalAlertRecord,
  UnassignedInquiryRecord,
  UpcomingSigningRecord,
} from './application/ports/home-dashboard-query';
export type { ReportingUserNames } from './application/ports/user-names';
export {
  GetUnassignedInquiries,
  type GetUnassignedInquiriesError,
} from './application/queries/get-unassigned-inquiries';
export {
  GetPendingOpportunities,
  type GetPendingOpportunitiesError,
} from './application/queries/get-pending-opportunities';
export {
  GetUpcomingSignings,
  type GetUpcomingSigningsError,
} from './application/queries/get-upcoming-signings';
export {
  GetPortalAlerts,
  type GetPortalAlertsError,
} from './application/queries/get-portal-alerts';
export {
  GetPortfolioSummary,
  type GetPortfolioSummaryError,
} from './application/queries/get-portfolio-summary';
export {
  ListAvailableProperties,
  type ListAvailablePropertiesError,
} from './application/queries/list-available-properties';
export {
  ListAvailableDevelopments,
  type ListAvailableDevelopmentsError,
} from './application/queries/list-available-developments';
export {
  GlobalSearch,
  type GlobalSearchError,
  type GlobalSearchSources,
} from './application/queries/global-search';
export type {
  BackgroundTaskCriteria,
  BackgroundTaskQuery,
  BackgroundTaskRecord,
} from './application/ports/background-task-query';
export {
  READ_OTHERS_BACKGROUND_TASKS,
  type BackgroundTaskScopeError,
} from './application/background-task-scope';
export {
  ListBackgroundTasks,
  type ListBackgroundTasksError,
} from './application/queries/list-background-tasks';
export {
  CountBackgroundTasks,
  type CountBackgroundTasksError,
} from './application/queries/count-background-tasks';
export { FINISHED_TASKS_WINDOW_DAYS } from './domain/background-tasks';
export type {
  PortalKindTally,
  PortalPublicationRequest,
  PublicationOverviewQuery,
  PublishableStatuses,
} from './application/ports/publication-overview-query';
export {
  GetPublicationOverview,
  type GetPublicationOverviewError,
} from './application/queries/get-publication-overview';
export {
  ListPortalPublications,
  type ListPortalPublicationsError,
  type PortalKindNotPublishedError,
} from './application/queries/list-portal-publications';
export { simplePlansOf } from './application/publication-support';
export {
  PUBLICATION_BUCKETS,
  publicationCriteria,
  publicationTier,
  type ListingTally,
  type PublicationBucket,
  type PublicationCriteria,
  type PublicationTier,
} from './domain/publication-buckets';
export type {
  FailedJobRecord,
  OutboxFailureRecord,
  OutboxStatusRecord,
  QueueJobCountsRecord,
  SystemHealthPageRequest,
  SystemHealthQuery,
} from './application/ports/system-health-query';
export {
  GetSystemHealth,
  SYSTEM_HEALTH_WINDOW_HOURS,
} from './application/queries/get-system-health';
export { ListFailedJobs, type ListFailedJobsError } from './application/queries/list-failed-jobs';
export {
  ListOutboxFailures,
  type ListOutboxFailuresError,
} from './application/queries/list-outbox-failures';
export type {
  ErrorLogCriteria,
  ErrorLogPageRequest,
  ErrorLogQuery,
  ErrorLogRecord,
  ErrorLogRepository,
} from './application/ports/error-log';
export { RecordErrorLog, type RecordErrorLogError } from './application/commands/record-error-log';
export { ListErrorLogs, type ListErrorLogsError } from './application/queries/list-error-logs';
export { GetErrorLog, type GetErrorLogError } from './application/queries/get-error-log';
export type { ErrorLogContext } from './domain/error-log';
