import { describe, expect, it } from 'vitest';

import { MAX_AGENT_WEIGHT, MAX_ERASED_CLIENT_IDS, MIN_AGENT_WEIGHT } from '../../shared';
import { CLIENT_ACTIVITY_KINDS, MAX_NOTE_LENGTH } from '../domain/client-activity';
import { ERASURE_CONFIRMATION_WORD, MAX_ERASED_MERGED_CLIENTS } from '../domain/client-erasure';
import { CLIENT_RELATION_KINDS } from '../domain/client-relation';
import { MAX_CLIENT_TAGS } from '../domain/client-tag';
import { CLIENT_KINDS, CLIENT_TYPES, EMAIL_KINDS, PHONE_KINDS } from '../domain/client-values';
import { CONTACT_CHANNELS } from '../domain/contact-channel';
import { INQUIRY_STATUSES } from '../domain/inquiry';
import { INQUIRY_SOURCES } from '../domain/inquiry-source';
import {
  MAX_CONDITION_VALUES,
  MAX_RULE_AGENTS,
  MAX_RULE_NAME_LENGTH,
} from '../domain/inquiry-assignment-rule';
import { INQUIRY_TAG_KINDS } from '../domain/inquiry-tags';
import { OPPORTUNITY_INTENTS, OPPORTUNITY_TYPES } from '../domain/opportunity';
import { CLOSE_REASON_RATINGS, MAX_CLOSE_REASONS } from '../domain/opportunity-close-reason';
import { OPPORTUNITY_RULES } from '../domain/opportunity-settings';
import { MAX_OPPORTUNITY_STAGES } from '../domain/opportunity-stage';
import {
  LISTING_REACTIONS,
  MAX_SHARED_PROPERTIES,
  SHARED_LISTING_CHANNELS,
  SHARED_LISTING_LIFETIME_DAYS,
} from '../domain/shared-listing';
import { OPPORTUNITY_STATUSES } from '../domain/opportunity-status';
import {
  MAX_SAVED_SEARCH_LOCATIONS,
  MAX_SAVED_SEARCH_NAME_LENGTH,
  MAX_SAVED_SEARCH_ROOMS,
  MAX_SAVED_SEARCHES_PER_CLIENT,
} from '../domain/saved-search';

import {
  CLOSE_REASON_RATING_VALUES,
  MAX_CLOSE_REASON_COUNT,
  MAX_OPPORTUNITY_STAGE_COUNT,
  OPPORTUNITY_RULE_VALUES,
  CLIENT_ACTIVITY_KIND_VALUES,
  CLIENT_KIND_VALUES,
  CLIENT_RELATION_KIND_VALUES,
  CLIENT_TYPE_VALUES,
  ClientFilterSchema,
  CONTACT_CHANNEL_VALUES,
  EMAIL_KIND_VALUES,
  INQUIRY_SOURCE_VALUES,
  INQUIRY_STATUS_VALUES,
  INQUIRY_TAG_KIND_VALUES,
  MAX_INQUIRY_RULE_AGENTS,
  MAX_INQUIRY_RULE_NAME_LENGTH,
  MAX_INQUIRY_RULE_VALUES,
  MAX_INQUIRY_RULE_WEIGHT,
  MIN_INQUIRY_RULE_WEIGHT,
  ERASURE_CONFIRMATION_WORD as CONTRACT_ERASURE_WORD,
  ListClientActivityQuerySchema,
  ListClientsQuerySchema,
  MAX_CLIENT_NOTE_LENGTH,
  MAX_TAGS_PER_CLIENT,
  OPPORTUNITY_STATUS_VALUES,
  PHONE_KIND_VALUES,
  OPPORTUNITY_INTENT_VALUES,
  OPPORTUNITY_TYPE_VALUES,
  CreateSavedSearchInputSchema,
  MAX_CLIENT_SAVED_SEARCHES,
  MAX_SAVED_SEARCH_LOCATION_COUNT,
  MAX_SAVED_SEARCH_MIN_ROOMS,
  MAX_SAVED_SEARCH_NAME,
  MAX_SHARED_PROPERTY_COUNT,
  PROPERTY_REACTION_VALUES,
  PROPERTY_SEND_CHANNEL_VALUES,
  SHARED_LISTING_LIFETIME_DAY_COUNT,
  SharedListingTokenSchema,
} from './index';

// Los contracts no pueden importar el dominio (van al cliente de React): replican sus enums.
describe('clients contracts', () => {
  it('mirror the domain enums', () => {
    expect(CONTACT_CHANNEL_VALUES).toEqual(CONTACT_CHANNELS);
    expect(INQUIRY_STATUS_VALUES).toEqual(INQUIRY_STATUSES);
    expect(INQUIRY_SOURCE_VALUES).toEqual(INQUIRY_SOURCES);
    expect(INQUIRY_TAG_KIND_VALUES).toEqual(INQUIRY_TAG_KINDS);
    expect(OPPORTUNITY_TYPE_VALUES).toEqual(OPPORTUNITY_TYPES);
    expect(OPPORTUNITY_INTENT_VALUES).toEqual(OPPORTUNITY_INTENTS);
    expect(CLIENT_KIND_VALUES).toEqual(CLIENT_KINDS);
    expect(CLIENT_TYPE_VALUES).toEqual(CLIENT_TYPES);
    expect(PHONE_KIND_VALUES).toEqual(PHONE_KINDS);
    expect(EMAIL_KIND_VALUES).toEqual(EMAIL_KINDS);
    expect(CLIENT_RELATION_KIND_VALUES).toEqual(CLIENT_RELATION_KINDS);
    expect(MAX_TAGS_PER_CLIENT).toBe(MAX_CLIENT_TAGS);
    expect(OPPORTUNITY_STATUS_VALUES).toEqual(OPPORTUNITY_STATUSES);
    expect(CLIENT_ACTIVITY_KIND_VALUES).toEqual(CLIENT_ACTIVITY_KINDS);
    expect(MAX_CLIENT_NOTE_LENGTH).toBe(MAX_NOTE_LENGTH);
    expect(CONTRACT_ERASURE_WORD).toBe(ERASURE_CONFIRMATION_WORD);
    expect(CLOSE_REASON_RATING_VALUES).toEqual(CLOSE_REASON_RATINGS);
    expect(OPPORTUNITY_RULE_VALUES).toEqual(OPPORTUNITY_RULES);
    expect(MAX_OPPORTUNITY_STAGE_COUNT).toBe(MAX_OPPORTUNITY_STAGES);
    expect(MAX_CLOSE_REASON_COUNT).toBe(MAX_CLOSE_REASONS);
    // El contacto suprimido más sus duplicados unificados.
    expect(MAX_ERASED_CLIENT_IDS).toBe(MAX_ERASED_MERGED_CLIENTS + 1);
  });

  it('mirror the shared listings rules', () => {
    expect(PROPERTY_SEND_CHANNEL_VALUES).toEqual(SHARED_LISTING_CHANNELS);
    expect(PROPERTY_REACTION_VALUES).toEqual(LISTING_REACTIONS);
    expect(MAX_SHARED_PROPERTY_COUNT).toBe(MAX_SHARED_PROPERTIES);
    expect(SHARED_LISTING_LIFETIME_DAY_COUNT).toBe(SHARED_LISTING_LIFETIME_DAYS);
  });

  it('accepts only well-formed link tokens', () => {
    expect(SharedListingTokenSchema.safeParse('a'.repeat(43)).success).toBe(true);
    expect(SharedListingTokenSchema.safeParse('a'.repeat(42)).success).toBe(false);
    expect(SharedListingTokenSchema.safeParse(`${'a'.repeat(42)}/`).success).toBe(false);
  });

  it('reads the activity filters from the URL', () => {
    const clientId = '00000000-0000-7000-8000-0000000000d1';
    expect(ListClientActivityQuerySchema.parse({ clientId, kind: 'note' })).toMatchObject({
      kind: 'note',
      sort: { field: 'occurredAt', direction: 'desc' },
    });
    expect(ListClientActivityQuerySchema.safeParse({ clientId, kind: 'email' }).success).toBe(
      false,
    );
  });

  it('reads the contacts list filters from the URL', () => {
    const query = ListClientsQuerySchema.parse({ owners: 'true', sort: '-name', page: '2' });
    expect(query).toMatchObject({
      owners: true,
      view: 'active',
      page: 2,
      sort: { field: 'name', direction: 'desc' },
    });
    expect(ClientFilterSchema.parse({ owners: false }).owners).toBe(false);
  });

  it('rejects an unknown sort and inverted date ranges', () => {
    expect(ListClientsQuerySchema.safeParse({ sort: 'email' }).success).toBe(false);
    expect(
      ClientFilterSchema.safeParse({ createdFrom: '2026-03-02', createdTo: '2026-03-01' }).success,
    ).toBe(false);
  });

  it('mirror the limits of the assignment rules', () => {
    expect(MAX_INQUIRY_RULE_VALUES).toBe(MAX_CONDITION_VALUES);
    expect(MAX_INQUIRY_RULE_AGENTS).toBe(MAX_RULE_AGENTS);
    expect(MAX_INQUIRY_RULE_NAME_LENGTH).toBe(MAX_RULE_NAME_LENGTH);
    expect([MIN_INQUIRY_RULE_WEIGHT, MAX_INQUIRY_RULE_WEIGHT]).toEqual([
      MIN_AGENT_WEIGHT,
      MAX_AGENT_WEIGHT,
    ]);
  });

  it('mirror the limits of the saved searches', () => {
    expect(MAX_CLIENT_SAVED_SEARCHES).toBe(MAX_SAVED_SEARCHES_PER_CLIENT);
    expect(MAX_SAVED_SEARCH_LOCATION_COUNT).toBe(MAX_SAVED_SEARCH_LOCATIONS);
    expect(MAX_SAVED_SEARCH_NAME).toBe(MAX_SAVED_SEARCH_NAME_LENGTH);
    expect(MAX_SAVED_SEARCH_MIN_ROOMS).toBe(MAX_SAVED_SEARCH_ROOMS);
  });

  it('checks the price range of a saved search for the form', () => {
    const base = { clientId: '00000000-0000-7000-8000-000000000001', operation: 'sale' };
    const parsed = CreateSavedSearchInputSchema.parse({
      ...base,
      currency: 'USD',
      minPrice: '100000',
      maxPrice: '150000,50',
      minRooms: '2',
    });
    expect(parsed).toMatchObject({
      minPrice: 10_000_000n,
      maxPrice: 15_000_050n,
      minRooms: 2,
      propertyTypes: [],
      locationIds: [],
      autoSend: false,
    });
    const paths = (input: object) =>
      CreateSavedSearchInputSchema.safeParse({ ...base, ...input }).error?.issues.map((i) =>
        i.path.join('.'),
      );
    expect(paths({ minPrice: '100' })).toEqual(['currency']);
    expect(paths({ currency: 'USD', minPrice: '200', maxPrice: '100' })).toEqual(['maxPrice']);
  });
});
