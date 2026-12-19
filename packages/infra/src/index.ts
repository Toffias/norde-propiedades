// API pública de @norde/infra. Solo se importa desde el composition root de cada app.

export {
  createDatabase,
  type Database,
  type DatabaseConnection,
  type DatabaseOptions,
} from './db/client';
export type { DbExecutor } from './db/executor';
export { DrizzleUnitOfWork } from './db/unit-of-work';

export { SystemClock } from './shared/system-clock';
export { UuidV7IdGenerator } from './shared/uuid-v7-id-generator';
export { DrizzleAuditLog } from './shared/drizzle-audit-log';
export { DrizzleOutboxPublisher } from './shared/drizzle-outbox-publisher';
export { maskEmail, maskPhone, type InfraLogger } from './shared/logger';
export {
  IP_GUARD_GROUPS,
  IpGuard,
  clientIpFromHeaders,
  ipRateKey,
  parseExemptIps,
  type IpGuardConfig,
  type IpGuardDecision,
  type IpGuardGroup,
  type IpLimit,
} from './shared/ip-guard';

export { createAppraisalsUnitOfWork } from './appraisals/appraisals-unit-of-work';
export { DrizzleAppraisalQuery } from './appraisals/drizzle-appraisal-query';
export {
  DrizzleAppraisalCodeSequence,
  DrizzleAppraisalRepository,
} from './appraisals/drizzle-appraisal-repository';

export { createCashUnitOfWork } from './cash/cash-unit-of-work';
export { DrizzleCashQuery } from './cash/drizzle-cash-query';

export {
  BetterAuthSessionReader,
  createAuth,
  type Auth,
  type AuthOptions,
} from './identity/better-auth';
export { DrizzleUserAccessQuery } from './identity/drizzle-user-access-query';
export { DrizzleDefaultAssignee } from './identity/drizzle-default-assignee';
export { BetterAuthPasswordHasher } from './identity/better-auth-password-hasher';
export { createIdentityUnitOfWork } from './identity/identity-unit-of-work';
export { DrizzleUserListQuery } from './identity/drizzle-user-list-query';
export { DrizzleRoleListQuery } from './identity/drizzle-role-list-query';
export { DrizzleDocumentContacts } from './identity/drizzle-document-contacts';
export { DrizzleOwnerContacts } from './clients/drizzle-owner-contacts';
export { DrizzleOrganizationQuery } from './identity/drizzle-organization-query';

export { DrizzlePropertySearchQuery } from './properties/drizzle-property-search-query';
export { DrizzlePublicLocationQuery } from './properties/drizzle-public-location-query';
export { DrizzlePanelPropertyListQuery } from './properties/drizzle-panel-property-list-query';
export { createPropertiesUnitOfWork } from './properties/properties-unit-of-work';
export { DrizzleDevelopmentListQuery } from './properties/drizzle-development-list-query';
export { DrizzlePublishedDevelopmentQuery } from './properties/drizzle-published-development-query';
export { DrizzleDevelopmentUnitImportQuery } from './properties/drizzle-development-unit-imports';
export { DrizzlePropertyImportQuery } from './properties/drizzle-property-imports';
export {
  DrizzleClientFavoriteErasure,
  DrizzleUserFavorites,
} from './identity/drizzle-user-favorites';
export { DrizzlePropertyClientErasure } from './properties/drizzle-property-client-erasure';
export {
  DrizzlePropertyReservationsQuery,
  DrizzleReservationListQuery,
} from './properties/drizzle-property-reservations-query';
export { DrizzlePropertyCatalogQuery } from './properties/drizzle-property-catalog-query';
export { DrizzleMediaQuery } from './properties/drizzle-media-query';
export { DrizzlePropertyDocumentQuery } from './properties/drizzle-property-documents';
export { DrizzlePropertyDetailLookups } from './properties/drizzle-property-detail-lookups';
export { DrizzleActorActivityQuery } from './audit/drizzle-actor-activity-query';
export { DrizzleAuditHistoryQuery } from './audit/drizzle-audit-history-query';
export { DrizzleHistoryReferenceNames } from './audit/drizzle-history-reference-names';
export { DrizzleNewsFeedQuery } from './audit/drizzle-news-feed-query';
export { DrizzlePropertyInterestQuery } from './clients/drizzle-property-interest-query';
export { DrizzleSearchMatchContactsQuery } from './clients/drizzle-search-match-contacts-query';
export {
  DrizzleFollowUpCandidatesQuery,
  DrizzleFollowUpMatchRepository,
  DrizzlePendingFollowUpsQuery,
} from './clients/drizzle-follow-up-repositories';
export { DrizzleHomeDashboardQuery } from './reporting/drizzle-home-dashboard-query';
export { DrizzlePublicationOverviewQuery } from './reporting/drizzle-publication-overview-query';
export { DrizzleBackgroundTaskQuery } from './reporting/drizzle-background-task-query';
export { DrizzleSystemHealthQuery } from './reporting/drizzle-system-health-query';
export { DrizzleErrorLogQuery, DrizzleErrorLogRepository } from './reporting/drizzle-error-log';
export { DrizzlePropertyStatisticsQuery } from './reporting/drizzle-property-statistics-query';
export { NominatimGeocoder } from './adapters/geocoding/nominatim-geocoder';
export { OsmStaticMaps } from './adapters/maps/osm-static-maps';
export { XlsxAppraisalExportWriter } from './adapters/exports/appraisal-export-writer';
export { FilePropertyExportWriter } from './adapters/exports/property-export-writer';
export { DrizzlePropertyExportDetails } from './properties/drizzle-property-export-details';
export { XlsxClientExportWriter } from './adapters/exports/client-export-writer';
export { XlsxDevelopmentUnitsExportWriter } from './adapters/exports/development-units-export-writer';
export { XlsxReservationExportWriter } from './adapters/exports/reservation-export-writer';
export { UploadedSpreadsheetReader } from './adapters/imports/uploaded-spreadsheet-reader';
export { XlsxSpreadsheetReader } from './adapters/imports/xlsx-spreadsheet-reader';
export { DrizzleClientListQuery } from './clients/drizzle-client-list-query';
export { DrizzleOpportunityPipelineQuery } from './clients/drizzle-opportunity-pipeline-query';
export { DrizzleOpportunityDeadlineQuery } from './clients/drizzle-opportunity-deadline-query';
export { DrizzleInquiryInboxQuery } from './clients/drizzle-inquiry-inbox-query';
export { DrizzleInquiryMatchQuery } from './clients/drizzle-inquiry-match-query';
export { DrizzleInquiryRepository } from './clients/drizzle-inquiry-repository';
export { DrizzleInquiryRuleQuery } from './clients/drizzle-inquiry-rule-query';
export { DrizzleInquiryRuleRepository } from './clients/drizzle-inquiry-rule-repository';
export { DrizzleQuickReplyQuery } from './clients/drizzle-quick-reply-query';
export { DrizzleClientTagQuery } from './clients/drizzle-client-tag-query';
export { DrizzleClientRelationQuery } from './clients/drizzle-client-relation-query';
export { DrizzleClientRecordQuery } from './clients/drizzle-client-record-query';
export { DrizzleClientSendsQuery } from './clients/drizzle-client-sends-query';
export {
  DrizzleClientActivityRepository,
  DrizzleFeaturedListingRepository,
} from './clients/drizzle-client-activity-repositories';
export { createClientsUnitOfWork } from './clients/clients-unit-of-work';
export { DrizzleClientImportQuery } from './clients/drizzle-client-imports';
export {
  DrizzleClientRepository,
  DrizzleOpportunityRepository,
} from './clients/drizzle-client-repositories';
export { createSettingsUnitOfWork } from './settings/settings-unit-of-work';
export {
  DrizzleCompanyFileRepository,
  DrizzleCompanySettingsRepository,
  DrizzleFileFolderRepository,
  DrizzleReferenceCodeSequenceRepository,
} from './settings/drizzle-settings-repositories';
export {
  DrizzleCompanyFilesQuery,
  DrizzleDirectory,
  DrizzleReferenceCodeSequenceQuery,
  DrizzleReferenceCodeUsage,
} from './settings/drizzle-settings-queries';
export { createPortalsUnitOfWork } from './portals/portals-unit-of-work';
export {
  DrizzlePortalAccountRepository,
  DrizzlePortalCredentialStore,
} from './portals/drizzle-portal-accounts';
export { DrizzleListingRepository } from './portals/drizzle-listing-repository';
export { DrizzlePortalListingCountsQuery } from './portals/drizzle-portal-listing-counts-query';
export { DrizzlePortalAdLookup } from './portals/drizzle-portal-ad-lookup';
export { MercadoLibreTokens } from './portals/mercadolibre-tokens';
export { mercadoLibreTrafficStore, zonapropTrafficStore } from './portals/portal-traffic-store';
export {
  MercadoLibrePortalConnector,
  type MercadoLibreAccessTokens,
  type MercadoLibrePortalConnectorOptions,
} from './adapters/portals/mercadolibre/mercadolibre-portal-connector';
export { MercadoLibreCategories } from './adapters/portals/mercadolibre/mercadolibre-categories';
export { MercadoLibreLocations } from './adapters/portals/mercadolibre/mercadolibre-locations';
export {
  MercadoLibreAccountReader,
  type MercadoLibreAccountReaderOptions,
} from './adapters/portals/mercadolibre/mercadolibre-account-reader';
export { MercadoLibreListingDiagnostics } from './adapters/portals/mercadolibre/mercadolibre-listing-diagnostics';
export {
  MercadoLibreAuthorizer,
  type MercadoLibreAppConfig,
  type MercadoLibreAuthorizerOptions,
} from './adapters/portals/mercadolibre/mercadolibre-authorizer';
export {
  TokkoPropertyApi,
  type TokkoApiConfig,
  type TokkoPropertyApiOptions,
} from './adapters/tokko/tokko-property-api';
export {
  ZonapropApi,
  type ZonapropApiConfig,
  type ZonapropApiError,
  type ZonapropApiOptions,
} from './adapters/portals/zonaprop/zonaprop-api';
export { ZonapropAccountDirectory } from './adapters/portals/zonaprop/zonaprop-account-directory';
export { ZonapropLocations } from './adapters/portals/zonaprop/zonaprop-locations';
export { ZonapropListingCatalog } from './adapters/portals/zonaprop/zonaprop-listing-catalog';
export { ZonapropLeads } from './adapters/portals/zonaprop/zonaprop-leads';
export {
  ZonapropPortalConnector,
  type ZonapropAgencyCode,
  type ZonapropPortalConnectorOptions,
} from './adapters/portals/zonaprop/zonaprop-portal-connector';
export { PortalConnectorsByProvider } from './adapters/portals/portal-connectors';
export {
  PortalAccountDirectoriesByProvider,
  type PortalPlanCredits,
} from './adapters/portals/portal-account-directories';
export { PortalLeadSourcesByProvider } from './adapters/portals/portal-lead-sources';
export { PortalListingCatalogsByProvider } from './adapters/portals/portal-listing-catalogs';
export { PortalListingStatesByProvider } from './adapters/portals/portal-listing-states';
export { CachedPortalCredits } from './adapters/portals/cached-portal-credits';
export { ZonapropListingStates } from './adapters/portals/zonaprop/zonaprop-listing-states';
export { ZonapropSupportReader } from './adapters/portals/zonaprop/zonaprop-support';
export { ConfiguredPortalEnvironments } from './adapters/portals/portal-environments';
export {
  MercadoLibreListingCatalog,
  type MercadoLibreListingCatalogOptions,
} from './adapters/portals/mercadolibre/mercadolibre-listing-catalog';
export {
  MercadoLibreLeads,
  type MercadoLibreLeadsOptions,
} from './adapters/portals/mercadolibre/mercadolibre-leads';
export { AesGcmSecretCipher, type SecretCipher } from './adapters/crypto/aes-gcm-secret-cipher';
export { RandomSharedListingTokens } from './adapters/crypto/random-shared-listing-tokens';
export { createConversationsUnitOfWork } from './conversations/conversations-unit-of-work';
export { DrizzleAiMonitoringQuery } from './conversations/drizzle-ai-monitoring';
export { DrizzleClientConversationErasure } from './conversations/drizzle-client-conversation-erasure';
export {
  DrizzleConversationRepository,
  DrizzleMessageLog,
} from './conversations/drizzle-conversation-repositories';

export {
  MetaWhatsAppMessenger,
  WHATSAPP_BUTTON_BODY_LIMIT,
  WHATSAPP_BUTTON_TITLE_LIMIT,
  WHATSAPP_CAPTION_LIMIT,
  WHATSAPP_MAX_BUTTONS,
  WHATSAPP_TEXT_LIMIT,
  type MetaWhatsAppMessengerOptions,
} from './adapters/whatsapp/meta-whatsapp-messenger';
export { openAIModeration } from './adapters/openai/openai-moderation';
export { OpenAIDescriptionWriter } from './adapters/openai/openai-description-writer';
export {
  WhatsAppAudioTranscriber,
  type WhatsAppAudioTranscriberOptions,
} from './adapters/whatsapp/whatsapp-audio-transcriber';
export { LogTeamNotifier, WebhookTeamNotifier } from './adapters/notifications/team-notifiers';
export { DrizzleNotifications } from './notifications/drizzle-notifications';
export { LogPublicSite, WebhookPublicSite } from './adapters/public-site/webhook-public-site';
export {
  WebInquiryClient,
  type WebInquiry,
  type WebInquiryOutcome,
} from './adapters/inquiries/web-inquiry-client';
export {
  WebSearchSubscriptionClient,
  type WebSearchSubscription,
  type WebSearchSubscriptionOutcome,
} from './adapters/subscriptions/web-search-subscription-client';
export {
  WebChatClient,
  type WebChatMessage,
  type WebChatListingSearch,
  type WebChatOutcome,
  type WebChatPropertyCard,
  type WebChatReply,
} from './adapters/web-chat/web-chat-client';
export { WebChatMessenger } from './adapters/web-chat/web-chat-messenger';
export { S3FileStorage, type S3FileStorageOptions } from './adapters/storage/s3-file-storage';
export { LocalFileStorage } from './adapters/storage/local-file-storage';
export { ResendMailer, type ResendMailerOptions } from './adapters/mail/resend-mailer';
export { HtmlSharedListingEmails } from './adapters/mail/html-shared-listing-emails';
export { HtmlSubscriptionConfirmationEmails } from './adapters/mail/html-subscription-confirmation-emails';
export { SharpImageWatermarker } from './adapters/images/sharp-image-watermarker';
export { SharpReservedBannerRenderer } from './adapters/images/sharp-reserved-banner-renderer';
export { SharpImageVariantGenerator } from './adapters/images/sharp-image-variant-generator';

export { OutboxRelay, type OutboxRelayOptions } from './jobs/outbox-relay';
export { purgePlatformTables, type HousekeepingResult } from './jobs/platform-housekeeping';
export {
  PgBossEventBus,
  type EventSubscription,
  type PgBossEventBusOptions,
  type ScheduledJob,
} from './jobs/pg-boss-event-bus';
export type { PublishedEvent } from './jobs/published-event';
export { createPinoErrorLogSink, type PinoErrorLogSink } from './reporting/pino-error-log-sink';
