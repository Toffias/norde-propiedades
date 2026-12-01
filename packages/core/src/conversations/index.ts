// API pública del módulo conversations (`@norde/core/conversations`).

export * from './contracts';
export {
  CONVERSATION_CHANNELS,
  CONVERSATION_STATUSES,
  Conversation,
  type AgentMemory,
  type ConversationChannel,
  type ConversationId,
  type ConversationSnapshot,
  type ConversationStatus,
} from './domain/conversation';
export type { ConversationEvent } from './domain/conversation.events';
export type { ConversationRepository } from './domain/conversation.repository';
export type { UsageLimits } from './domain/reply-policy';
export type { ConversationPolicy } from './application/conversation-policy';
export type {
  ChannelMessenger,
  ChannelMessengers,
  DeliveryFailedError,
} from './application/ports/channel-messenger';
export type {
  ConversationsTransaction,
  ConversationsUnitOfWork,
} from './application/ports/conversations-transaction';
export type {
  InboundMessageEntry,
  MessageLog,
  OutboundMessageEntry,
} from './application/ports/message-log';
export {
  ReceiveInboundMessages,
  type ReceiveInboundMessagesError,
} from './application/commands/receive-inbound-messages';
export { SendReply, type SendReplyError } from './application/commands/send-reply';
export {
  TranscribeAudioMessage,
  type TranscribeAudioMessageError,
} from './application/commands/transcribe-audio-message';
export type { AudioTooLargeError, AudioTranscriber } from './application/ports/audio-transcriber';
export {
  EraseClientConversations,
  type EraseClientConversationsError,
} from './application/handlers/erase-client-conversations';
export type { ClientConversationErasure } from './application/ports/client-conversation-erasure';
export {
  MoveMergedClientConversations,
  type MoveMergedClientConversationsError,
} from './application/handlers/move-merged-client-conversations';
export type { ClientConversationMerge } from './application/ports/client-conversation-merge';
export {
  AI_LIMITS,
  AI_LIMIT_DEFINITIONS,
  AI_LIMIT_SOURCES,
  limitHitBucket,
  limitHitSubject,
  limitsOf,
  type AiLimit,
  type AiLimitDefinition,
  type AiLimitSource,
  type AiUsageKind,
} from './domain/ai-monitoring';
export type {
  AiLimitHitEntry,
  AiMonitoringLog,
  AiUsageEntry,
} from './application/ports/ai-monitoring-log';
export type {
  AiLimitHitCounts,
  AiLimitHitFilter,
  AiLimitHitRow,
  AiLimitSettingsRow,
  AiMonitoringQuery,
  AiUsageTotals,
} from './application/ports/ai-monitoring-query';
export {
  RecordAiLimitHit,
  type RecordAiLimitHitError,
} from './application/commands/record-ai-limit-hit';
export { RecordAiUsage, type RecordAiUsageError } from './application/commands/record-ai-usage';
export {
  ReportAiLimitSettings,
  type ReportAiLimitSettingsError,
} from './application/commands/report-ai-limit-settings';
export { GetAiMonitoringSummary } from './application/queries/get-ai-monitoring-summary';
export {
  ListAiLimitHits,
  type ListAiLimitHitsError,
} from './application/queries/list-ai-limit-hits';
