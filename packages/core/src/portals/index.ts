// API pública del módulo portals (`@norde/core/portals`).

export * from './contracts';

export {
  LISTING_OWNER_KINDS,
  PORTAL_CATALOG,
  LISTING_SCOPES,
  PORTAL_CONNECTION_METHODS,
  PORTALS,
  isPortalId,
  portalPublishes,
  listingTypeOfPlan,
  requestedPlan,
  type ListingOwnerKind,
  type ListingScope,
  type PortalConnectionMethod,
  type PortalDefinition,
  type PortalId,
  type PortalLeadChannel,
  type PortalProvider,
} from './domain/portal';
export {
  PortalAccount,
  type PortalAccountChangedError,
  type PortalAccountInUseError,
  type PortalAccountSnapshot,
  type PortalConnection,
  type PortalNotConnectedError,
} from './domain/portal-account';
export { LEADS_LOOKBACK_DAYS, LEADS_MAX_LOOKBACK_DAYS } from './domain/portal-account';
export type { PortalAccountRepository } from './domain/portals.repository';

export type { ValidationFailedError } from './application/portals-input';
export type { WrongConnectionMethodError } from './application/connection-method';
export { canSeePortals } from './application/portals-access';
export type {
  PortalAuthorizationError,
  PortalAuthorizationGrant,
  PortalAuthorizationRejectedError,
  PortalAuthorizationRequest,
  PortalAuthorizer,
  PortalCredentials,
  PortalNotConfiguredError,
  PortalUnavailableError,
} from './application/ports/portal-authorizer';
export type {
  PortalAccountBlockedError,
  PortalAccountDirectory,
  PortalAccountLookupError,
  PortalAccountMatch,
  PortalAccountNotFoundError,
  PortalAccountUnlinkedError,
  PortalCredit,
  PortalCreditsError,
} from './application/ports/portal-account-directory';
export type {
  PortalCredentialStore,
  PortalsTransaction,
  PortalsUnitOfWork,
} from './application/ports/portals-transaction';

export {
  StartPortalConnection,
  type StartPortalConnectionError,
} from './application/commands/start-portal-connection';
export {
  ConnectPortalAccount,
  type ConnectPortalAccountError,
  type InvalidAuthorizationStateError,
} from './application/commands/connect-portal-account';
export {
  ConnectPortalAccountWithCode,
  type ConnectPortalAccountWithCodeError,
} from './application/commands/connect-portal-account-with-code';
export {
  DisconnectPortalAccount,
  type DisconnectPortalAccountError,
  type DisconnectPortalAccountOutcome,
} from './application/commands/disconnect-portal-account';
export {
  CloseAccountListings,
  type CloseAccountListingsError,
  type CloseAccountListingsOutcome,
} from './application/commands/close-account-listings';
export {
  SetPortalAccountEnabled,
  type SetPortalAccountEnabledError,
} from './application/commands/set-portal-account-enabled';
export {
  ListPortalAccounts,
  type ListPortalAccountsError,
} from './application/queries/list-portal-accounts';
export {
  GetPortalCredits,
  type GetPortalCreditsError,
} from './application/queries/get-portal-credits';
export {
  GetPortalPackages,
  type GetPortalPackagesError,
} from './application/queries/get-portal-packages';
export type {
  PortalPackage,
  PortalPackageContent,
  PortalPackageQuota,
  PortalPackageReader,
} from './application/ports/portal-packages';

export {
  LISTING_INTENTS,
  LISTING_OPERATIONS,
  LISTING_STATUSES,
  LISTING_TYPES,
  Listing,
  developmentAvailability,
  ownerAvailability,
  type ListingClosedError,
  type ListingId,
  type ListingOwner,
  type ListingIntent,
  type ListingNotClosedError,
  type ListingTypeFixedError,
  type ListingOperation,
  type ListingSnapshot,
  type ListingStatus,
  type ListingSyncStep,
  type ListingType,
  type OwnerAvailability,
  type AwaitingListingStatus,
  type CreatedListingState,
  type ListingAutomaticRetry,
  type RemoteListingState,
} from './domain/listing';
export type {
  ListingChangedOnPortal,
  ListingEvent,
  ListingSyncFailed,
  ListingSyncRequested,
  PortalAccountClosingRequested,
  PortalLeadsArrived,
} from './domain/listing.events';
export type { ListingRepository } from './domain/portals.repository';
export type {
  ListingPropertyKind,
  ListingSource,
  ListingSourceContact,
  ListingSourceOperation,
  ListingSourcePhoto,
  ListingSourceReader,
} from './application/ports/listing-source';
export type {
  DevelopmentListingSource,
  DevelopmentListingSourceReader,
  ListingConstructionStage,
  ListingDevelopmentKind,
} from './application/ports/development-listing-source';
export type {
  DevelopmentListingContent,
  PropertyListingContent,
  PortalConnector,
  MercadoLibrePropertyValidator,
  MercadoLibrePropertyValidation,
  MercadoLibreValidationOutcome,
  PortalCreatedListing,
  PortalCredentialsMissingError,
  PortalListingContent,
  PortalListingState,
  PortalListingUpdate,
  PortalRejectedError,
  PortalSyncError,
} from './application/ports/portal-connector';
export { contentFingerprint, type ListingNotFoundError } from './application/listing-support';

export {
  RequestPublication,
  type ForeignListing,
  type ListingAlreadyExistsError,
  type MissingListingDataError,
  type OperationNotOfferedError,
  type PortalNotEnabledError,
  type PortalNotForPropertiesError,
  type PriceRequiredError,
  type PropertyNotAvailableError,
  type RequestPublicationError,
  type UnitPublishedWithDevelopmentError,
} from './application/commands/request-publication';
export { PauseListing, type PauseListingError } from './application/commands/pause-listing';
export { ResumeListing, type ResumeListingError } from './application/commands/resume-listing';
export {
  UnpublishListing,
  type UnpublishListingError,
} from './application/commands/unpublish-listing';
export {
  ChangeListingType,
  type ChangeListingTypeError,
} from './application/commands/change-listing-type';
export {
  PORTAL_LEAD_KINDS,
  isLeadPlaceholder,
  leadInquiry,
  type PortalLead,
  type PortalLeadInquiry,
  type PortalLeadKind,
} from './domain/portal-lead';
export type {
  PortalLeadNotifications,
  PortalLeadPage,
  PortalLeadRejected,
  PortalLeadSink,
  PortalLeadSource,
} from './application/ports/portal-leads';
export {
  PullPortalLeads,
  type RejectedPortalLead,
  type PullPortalLeadsError,
  type PullPortalLeadsOutcome,
} from './application/commands/pull-portal-leads';
export {
  NotifyPortalLeads,
  type NotifyPortalLeadsError,
} from './application/commands/notify-portal-leads';
export {
  NotifyAccountLeads,
  type NotifyAccountLeadsError,
} from './application/commands/notify-account-leads';
export {
  NotifyListingChanged,
  type NotifyListingChangedError,
} from './application/commands/notify-listing-changed';
export { ObserveCreatedListing } from './application/commands/observe-created-listing';
export {
  ReconcileListing,
  type ReconcileListingError,
} from './application/commands/reconcile-listing';
export {
  EnablePortalLeadNotifications,
  type EnablePortalLeadNotificationsError,
} from './application/commands/enable-portal-lead-notifications';
export {
  LinkPortalListing,
  type LinkPortalListingError,
  type RemoteListingAlreadyLinkedError,
  type RemoteListingIsDevelopmentError,
  type RemoteListingOperationUnknownError,
  type RemoteListingNotFoundError,
} from './application/commands/link-portal-listing';
export {
  ListRemoteListings,
  type ListRemoteListingsError,
} from './application/queries/list-remote-listings';
export type {
  DevelopmentByCode,
  DevelopmentCodeLookup,
  PortalListingCatalog,
  PropertyByCode,
  PropertyCodeLookup,
  RemoteDevelopment,
  RemoteDevelopmentUnit,
  RemoteListing,
  RemoteListingOfOtherAccountError,
} from './application/ports/portal-listing-catalog';
export {
  RequestDevelopmentPublication,
  type DevelopmentNotMarketingError,
  type ListingDevelopmentNotFoundError,
  type NoPublishableUnitsError,
  type PortalNotForDevelopmentsError,
  type RequestDevelopmentPublicationError,
} from './application/commands/request-development-publication';
export {
  LinkDevelopmentListing,
  type LinkDevelopmentListingError,
} from './application/commands/link-development-listing';
export {
  ListRemoteDevelopments,
  type ListRemoteDevelopmentsError,
} from './application/queries/list-remote-developments';
export {
  GetDevelopmentListings,
  type GetDevelopmentListingsError,
} from './application/queries/get-development-listings';
export {
  ChangeListingPlan,
  type ChangeListingPlanError,
} from './application/commands/change-listing-plan';
export { publishableUnits } from './application/listing-plan';
export type {
  ListingPlanError,
  NoCreditsLeftError,
  PlanNotOfferedError,
  PlanRequiredError,
} from './application/listing-plan';
export { ResyncListing, type ResyncListingError } from './application/commands/resync-listing';
export {
  RequestListingSync,
  type RequestListingSyncError,
} from './application/commands/request-listing-sync';
export {
  RequestAllListingsSync,
  type RequestAllListingsSyncError,
} from './application/commands/request-all-listings-sync';
export {
  ReconcileListings,
  type ReconcileListingsError,
  type ReconcileListingsOutcome,
} from './application/commands/reconcile-listings';
export {
  LINKED_LISTING_STATUSES,
  type LinkedListingStatus,
  type PortalListingCount,
  type PortalListingCounter,
} from './application/ports/portal-listing-counts';
export type {
  PortalListingStateReader,
  RemoteListingStates,
  UnreadListingCause,
} from './application/ports/portal-listing-states';
export type {
  PortalListingStats,
  PortalListingStatsReader,
} from './application/ports/portal-listing-stats';
export type {
  PortalItemDiagnosis,
  PortalListingDiagnosis,
  PortalListingDiagnosticsReader,
} from './application/ports/portal-listing-diagnostics';
export {
  DiagnosePortalListings,
  type DiagnosePortalListingsError,
} from './application/queries/diagnose-portal-listings';
export { ValidateMercadoLibreListing } from './application/queries/validate-mercadolibre-listing';
export {
  sandboxPortals,
  type PortalEnvironment,
  type PortalEnvironmentReader,
} from './application/ports/portal-environment';
export type {
  PortalProbe,
  ZonapropAdProbes,
  ZonapropAdRef,
  ZonapropSupport,
  ZonapropCallbackTarget,
  ZonapropTestLeadEvent,
} from './application/ports/zonaprop-support';
export {
  DiagnoseZonaprop,
  type DiagnoseZonapropError,
} from './application/queries/diagnose-zonaprop';
export {
  SendZonapropTestLead,
  type ListingNotOnZonapropError,
  type PortalNotSandboxError,
  type SendZonapropTestLeadError,
} from './application/commands/send-zonaprop-test-lead';
export {
  GetListingStats,
  LISTING_STATS_DAYS,
  type GetListingStatsError,
  type ListingStatsNotAvailableError,
} from './application/queries/get-listing-stats';
export {
  SyncListing,
  type SyncListingError,
  type SyncListingOutcome,
} from './application/commands/sync-listing';
export {
  GetPropertyListings,
  type GetPropertyListingsError,
} from './application/queries/get-property-listings';
export { parsePortalAdReference, type PortalAdReference } from './domain/portal-ad-reference';
export type { PortalAdLookup } from './application/ports/portal-ad-lookup';
export {
  FindPropertyByPortalAd,
  type FindPropertyByPortalAdError,
} from './application/queries/find-property-by-portal-ad';
