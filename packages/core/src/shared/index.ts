// API pública del shared kernel (`@norde/core/shared`).

export { AggregateRoot } from './domain/aggregate-root';
export type { DomainEvent } from './domain/domain-event';
export { parseId, type Id, type InvalidIdError } from './domain/id';
export { Err, Ok, err, ok, type Result } from './domain/result';
export { Email, type InvalidEmailError } from './domain/value-objects/email';
export {
  Phone,
  type ArgentinePhoneParts,
  type InvalidPhoneError,
} from './domain/value-objects/phone';
export { isTokkoUnassignedAgent } from './domain/tokko-migration';
export { htmlToText, normalizeRichText, sanitizeRichText } from './domain/rich-text';
export {
  MAX_AGENT_WEIGHT,
  MIN_AGENT_WEIGHT,
  pickWeighted,
  type WeightedAgent,
} from './domain/weighted-distribution';

export { Actor, type Permission, type SystemActorName } from './application/actor';
export type { ForbiddenError } from './application/errors';
export {
  auditAction,
  auditCreated,
  auditUpdated,
  diffChanges,
  toAuditValue,
  type AuditState,
  type AuditTarget,
} from './application/audit';
export {
  ErasedClientsInputSchema,
  MAX_ERASED_CLIENT_IDS,
  type ErasedClientsInput,
} from './application/erased-clients';
export { MergedClientInputSchema, type MergedClientInput } from './application/merged-clients';
export type { OwnerBranchMove } from './domain/owner-branch-move';
export type { OwnedBatch } from './domain/owned-batch';
export {
  PORTFOLIO_REASSIGNMENT_BATCH_SIZE,
  PortfolioReassignmentInputSchema,
  type PortfolioPartFailure,
  type PortfolioReassignmentInput,
  type RequesterActors,
} from './application/portfolio-reassignment';
export {
  USER_BRANCH_CHANGE_BATCH_SIZE,
  UserBranchChangeInputSchema,
  type UserBranchChangeInput,
} from './application/user-branch-change';
export {
  idempotencyScope,
  runIdempotent,
  type IdempotencyClaim,
  type IdempotencyKeys,
  type IdempotencyScope,
} from './application/idempotency';
export { nextId } from './application/next-id';
export {
  toOffsetLimit,
  toPage,
  type Page,
  type PageRequest,
  type PageSlice,
} from './application/pagination';
export type {
  AuditChanges,
  AuditEntry,
  AuditLog,
  AuditSource,
  AuditValue,
  Clock,
  EventPublisher,
  FieldChange,
  IdGenerator,
  UnitOfWork,
} from './application/ports';
export type {
  Spreadsheet,
  SpreadsheetReader,
  SpreadsheetRow,
  UnreadableSpreadsheetError,
} from './application/spreadsheet-reader';
