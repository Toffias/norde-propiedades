import { describe, expect, it } from 'vitest';

import { unwrap, unwrapErr } from '../../../shared/testing';
import { StubPropertyCatalogQuery, TEST_OUTSIDER, TEST_PRODUCER } from '../../testing';
import { GetRelatedLocations, MAX_RELATED_LOCATIONS } from './get-related-locations';

const CABA = '01920000-0000-7000-8001-0000000000a1';
const PALERMO = '01920000-0000-7000-8001-0000000000a2';
const SOHO = '01920000-0000-7000-8001-0000000000a3';

describe('GetRelatedLocations', () => {
  it('returns the locations with their ancestors and descendants, once each', async () => {
    const catalog = new StubPropertyCatalogQuery();
    catalog.relatedLocations = new Map([[PALERMO, [CABA, SOHO]]]);

    const ids = unwrap(
      await new GetRelatedLocations({ catalog }).execute(
        { locationIds: [PALERMO, PALERMO.toUpperCase()] },
        TEST_PRODUCER,
      ),
    );

    expect(ids).toEqual([PALERMO, CABA, SOHO]);
    expect(catalog.calls).toEqual([
      { method: 'relatedLocationIds', criteria: { ids: [PALERMO], limit: MAX_RELATED_LOCATIONS } },
    ]);
  });

  it('rejects an empty list', async () => {
    const catalog = new StubPropertyCatalogQuery();
    expect(
      unwrapErr(
        await new GetRelatedLocations({ catalog }).execute({ locationIds: [] }, TEST_PRODUCER),
      ),
    ).toMatchObject({ type: 'InvalidInput' });
  });

  it('needs properties:read', async () => {
    const catalog = new StubPropertyCatalogQuery();
    expect(
      unwrapErr(
        await new GetRelatedLocations({ catalog }).execute({ locationIds: [CABA] }, TEST_OUTSIDER),
      ),
    ).toEqual({ type: 'Forbidden' });
  });
});
