import { describe, expect, it } from 'vitest';

import { AI_LIMITS, AI_LIMIT_SOURCES, AI_USAGE_KINDS } from '../domain/ai-monitoring';
import { CONVERSATION_CHANNELS } from '../domain/conversation';

import {
  AI_LIMIT_SOURCE_VALUES,
  AI_LIMIT_VALUES,
  AI_USAGE_KIND_VALUES,
  CONVERSATION_CHANNEL_VALUES,
} from './index';

describe('conversations contracts', () => {
  it('mirror the domain enums', () => {
    expect(CONVERSATION_CHANNEL_VALUES).toEqual(CONVERSATION_CHANNELS);
    expect(AI_LIMIT_VALUES).toEqual(AI_LIMITS);
    expect(AI_LIMIT_SOURCE_VALUES).toEqual(AI_LIMIT_SOURCES);
    expect(AI_USAGE_KIND_VALUES).toEqual(AI_USAGE_KINDS);
  });
});
