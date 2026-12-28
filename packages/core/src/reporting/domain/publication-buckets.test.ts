import { describe, expect, it } from 'vitest';

import { PUBLICATION_BUCKET_VALUES } from '../contracts';
import {
  PUBLICATION_BUCKETS,
  publicationCriteria,
  publicationTier,
  tallyPublications,
} from './publication-buckets';

describe('publication buckets', () => {
  it('matches the values of the contract', () => {
    expect([...PUBLICATION_BUCKETS]).toEqual([...PUBLICATION_BUCKET_VALUES]);
  });
});

describe('publicationTier', () => {
  it('is featured by its listing type (MercadoLibre)', () => {
    expect(publicationTier('featured', undefined)).toBe('featured');
    expect(publicationTier('simple', undefined)).toBe('simple');
  });

  it('is featured by any plan but SIMPLE (Zonaprop)', () => {
    expect(publicationTier('simple', 'SIMPLE')).toBe('simple');
    expect(publicationTier('simple', 'HOME')).toBe('featured');
    expect(publicationTier('simple', 'SUPERDESTACADO')).toBe('featured');
  });

  it('is simple with silver and featured with any gold plan (MercadoLibre)', () => {
    expect(publicationTier('simple', 'silver')).toBe('simple');
    expect(publicationTier('featured', 'gold')).toBe('featured');
    expect(publicationTier('featured', 'gold_premium')).toBe('featured');
    expect(publicationTier('featured', 'gold_special')).toBe('featured');
  });

  it('is featured with gold_special even when it was stored as simple (linked from Tokko)', () => {
    expect(publicationTier('simple', 'gold_special')).toBe('featured');
  });
});

describe('publicationCriteria', () => {
  it('splits the published listings by tier', () => {
    expect(publicationCriteria('published')).toEqual({
      kind: 'listed',
      statuses: ['published'],
      tier: undefined,
      portalPaused: undefined,
    });
    expect(publicationCriteria('featured')).toMatchObject({
      statuses: ['published'],
      tier: 'featured',
    });
    expect(publicationCriteria('simple')).toMatchObject({
      statuses: ['published'],
      tier: 'simple',
    });
  });

  it('tells the listings paused by the portal from the ones paused by the team', () => {
    expect(publicationCriteria('review')).toMatchObject({
      statuses: ['paused', 'payment_required'],
      portalPaused: true,
    });
    expect(publicationCriteria('paused')).toMatchObject({
      statuses: ['paused'],
      portalPaused: false,
    });
  });

  it('looks for the errors, the pending and what is missing', () => {
    expect(publicationCriteria('error')).toMatchObject({ statuses: ['error'] });
    expect(publicationCriteria('pending')).toMatchObject({ statuses: ['pending', 'processing'] });
    expect(publicationCriteria('missing')).toEqual({ kind: 'missing' });
  });
});

describe('tallyPublications with listings awaiting the portal', () => {
  it('counts processing as pending and unpaid as review, never as published', () => {
    const counts = tallyPublications(
      [
        { status: 'processing', listingType: 'simple', plan: undefined, hasReason: true, count: 2 },
        {
          status: 'payment_required',
          listingType: 'simple',
          plan: undefined,
          hasReason: true,
          count: 1,
        },
      ],
      0,
    );
    expect(counts).toMatchObject({ pending: 2, review: 1, published: 0 });
  });
});

describe('tallyPublications', () => {
  const tally = (
    status: string,
    count: number,
    extra: { listingType?: string; plan?: string; hasReason?: boolean } = {},
  ) => ({
    status,
    listingType: extra.listingType ?? 'simple',
    plan: extra.plan,
    hasReason: extra.hasReason ?? false,
    count,
  });

  it('folds the aggregates into the counters', () => {
    expect(
      tallyPublications(
        [
          tally('published', 5),
          tally('published', 2, { listingType: 'featured' }),
          tally('published', 3, { plan: 'HOME' }),
          tally('published', 1, { plan: 'SIMPLE' }),
          tally('pending', 4),
          tally('paused', 6),
          tally('paused', 7, { hasReason: true }),
          tally('error', 8),
        ],
        9,
      ),
    ).toEqual({
      published: 11,
      simple: 6,
      featured: 5,
      pending: 4,
      paused: 6,
      review: 7,
      error: 8,
      missing: 9,
    });
  });

  it('counts the silver listings of MercadoLibre as simple', () => {
    expect(
      tallyPublications(
        [
          tally('published', 10, { plan: 'silver' }),
          tally('published', 2, { listingType: 'featured', plan: 'gold_premium' }),
          tally('published', 1, { plan: 'gold_special' }),
        ],
        0,
      ),
    ).toMatchObject({ published: 13, simple: 10, featured: 3 });
  });

  it('ignores the unpublished listings', () => {
    expect(tallyPublications([tally('unpublished', 3)], 0)).toMatchObject({
      published: 0,
      paused: 0,
      error: 0,
    });
  });
});
