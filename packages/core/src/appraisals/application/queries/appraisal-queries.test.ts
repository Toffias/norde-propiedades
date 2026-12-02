import { describe, expect, it } from 'vitest';

import { InMemoryAuditHistoryQuery, InMemoryHistoryReferenceNames } from '../../../audit/testing';
import { unwrap, unwrapErr } from '../../../shared/testing';
import {
  APPRAISAL_ID,
  APPRAISER_ID,
  appraisalDetailItem,
  appraisalSnapshot,
  BRANCH_ID,
  InMemoryPanelDirectory,
  PRODUCER_ID,
  REQUESTER_ID,
  StubAppraisalQuery,
  TEST_APPRAISER,
  TEST_MANAGER,
  TEST_NOW,
  TEST_OTHER_AGENT,
  TEST_OUTSIDER,
  TEST_PRODUCER,
} from '../../testing';
import { GetAppraisal } from './get-appraisal';
import { GetSourceAppraisal } from './get-source-appraisal';
import { ListAppraisalHistory } from './list-appraisal-history';
import { ListAppraisals } from './list-appraisals';

const directory = new InMemoryPanelDirectory({
  user: new Map([
    [PRODUCER_ID, 'Camila Díaz'],
    [APPRAISER_ID, 'Juan Gómez'],
  ]),
  branch: new Map([[BRANCH_ID, 'Centro']]),
});

const ITEM = appraisalDetailItem(appraisalSnapshot({ appraiserUserId: APPRAISER_ID }));

describe('ListAppraisals', () => {
  it('passes the filters to the query and resolves the names', async () => {
    const appraisals = new StubAppraisalQuery([ITEM]);
    const list = new ListAppraisals({ appraisals, directory });

    const page = unwrap(
      await list.execute(
        {
          // Un param repetido en la URL llega como lista: los estados de los dos grupos.
          status: ['pending', 'appraised'],
          propertyType: 'house',
          producerId: PRODUCER_ID,
          createdFrom: '2026-10-01',
          createdTo: '2026-10-31',
          visitTo: '2026-10-15',
          sort: '-visitAt',
          pageSize: 10,
          page: 2,
        },
        TEST_PRODUCER,
      ),
    );

    expect(appraisals.requests).toEqual([
      {
        visibility: { kind: 'own', ownerId: PRODUCER_ID },
        deleted: false,
        statuses: ['requested', 'visit_scheduled', 'appraised'],
        propertyType: ['house'],
        producerUserId: PRODUCER_ID,
        appraiserUserId: undefined,
        branchId: undefined,
        created: {
          from: new Date('2026-10-01T03:00:00.000Z'),
          to: new Date('2026-11-01T03:00:00.000Z'),
        },
        visit: { from: undefined, to: new Date('2026-10-16T03:00:00.000Z') },
        sort: { field: 'visitAt', direction: 'desc' },
        offset: 10,
        limit: 10,
      },
    ]);
    expect(page).toMatchObject({ page: 2, pageSize: 10, total: 1 });
  });

  it('returns the rows with names', async () => {
    const list = new ListAppraisals({ appraisals: new StubAppraisalQuery([ITEM]), directory });
    const page = unwrap(await list.execute({}, TEST_PRODUCER));
    expect(page.items).toEqual([
      expect.objectContaining({
        id: APPRAISAL_ID,
        code: 'TAS0001',
        requester: { id: REQUESTER_ID, name: 'Ana Pérez' },
        producer: { id: PRODUCER_ID, name: 'Camila Díaz' },
        appraiser: { id: APPRAISER_ID, name: 'Juan Gómez' },
        branch: { id: BRANCH_ID, name: 'Centro' },
      }),
    ]);
  });

  it('shows everything with read-others', async () => {
    const appraisals = new StubAppraisalQuery();
    const list = new ListAppraisals({ appraisals, directory });
    unwrap(await list.execute({}, TEST_MANAGER));
    expect(appraisals.requests[0]?.visibility).toEqual({ kind: 'all' });
  });

  it('opens the trash only with appraisals:delete', async () => {
    const appraisals = new StubAppraisalQuery();
    const list = new ListAppraisals({ appraisals, directory });
    unwrap(await list.execute({ view: 'trash' }, TEST_PRODUCER));
    expect(appraisals.requests[0]?.deleted).toBe(true);
    expect(unwrapErr(await list.execute({ view: 'trash' }, TEST_APPRAISER))).toEqual({
      type: 'Forbidden',
    });
  });

  it('rejects invalid filters and a user without appraisals:read', async () => {
    const list = new ListAppraisals({ appraisals: new StubAppraisalQuery(), directory });
    const invalid = unwrapErr(
      await list.execute({ createdFrom: '2026-10-10', createdTo: '2026-10-01' }, TEST_PRODUCER),
    );
    expect(invalid.type).toBe('InvalidInput');
    expect(unwrapErr(await list.execute({}, TEST_OUTSIDER))).toEqual({ type: 'Forbidden' });
  });
});

describe('GetAppraisal', () => {
  it('returns the detail to the producer, the appraiser and management', async () => {
    const get = new GetAppraisal({ appraisals: new StubAppraisalQuery([ITEM]), directory });
    for (const actor of [TEST_PRODUCER, TEST_APPRAISER, TEST_MANAGER]) {
      const detail = unwrap(await get.execute({ appraisalId: APPRAISAL_ID }, actor));
      expect(detail).toMatchObject({
        id: APPRAISAL_ID,
        rooms: 5,
        condition: 'good',
        nextStatuses: ['visit_scheduled', 'appraised', 'discarded'],
      });
    }
  });

  it('adds the value per m² of each comparable and whether it can be converted', async () => {
    const appraised = appraisalDetailItem(
      appraisalSnapshot({
        status: 'appraised',
        result: {
          sale: { minCents: 1n, maxCents: 2n, currency: 'USD' },
          rent: undefined,
          comparables: [
            {
              address: 'Mitre 1500',
              priceCents: 11_800_000n,
              currency: 'USD',
              surfaceM2: 65,
              url: undefined,
              note: undefined,
            },
          ],
          observations: undefined,
        },
      }),
    );
    const get = new GetAppraisal({ appraisals: new StubAppraisalQuery([appraised]), directory });
    const detail = unwrap(await get.execute({ appraisalId: APPRAISAL_ID }, TEST_PRODUCER));
    expect(detail.convertible).toBe(true);
    expect(detail.reportable).toBe(true);
    expect(detail.result.comparables[0]?.pricePerM2).toEqual({
      amountCents: 181_538n,
      currency: 'USD',
    });

    const requested = new GetAppraisal({ appraisals: new StubAppraisalQuery([ITEM]), directory });
    const pending = unwrap(await requested.execute({ appraisalId: APPRAISAL_ID }, TEST_PRODUCER));
    expect(pending.convertible).toBe(false);
    expect(pending.reportable).toBe(false);
  });

  it("hides other people's appraisals without read-others", async () => {
    const get = new GetAppraisal({ appraisals: new StubAppraisalQuery([ITEM]), directory });
    expect(unwrapErr(await get.execute({ appraisalId: APPRAISAL_ID }, TEST_OTHER_AGENT))).toEqual({
      type: 'AppraisalNotFound',
    });
    expect(unwrapErr(await get.execute({ appraisalId: APPRAISAL_ID }, TEST_OUTSIDER))).toEqual({
      type: 'Forbidden',
    });
  });

  it('reports a missing appraisal', async () => {
    const get = new GetAppraisal({ appraisals: new StubAppraisalQuery(), directory });
    expect(unwrapErr(await get.execute({ appraisalId: APPRAISAL_ID }, TEST_PRODUCER))).toEqual({
      type: 'AppraisalNotFound',
    });
  });
});

describe('GetSourceAppraisal', () => {
  const PROPERTY_ID = '00000000-0000-7000-8000-0000000000e1';
  const CONVERTED = appraisalDetailItem(
    appraisalSnapshot({
      appraiserUserId: APPRAISER_ID,
      status: 'converted',
      convertedPropertyId: PROPERTY_ID,
      result: {
        sale: { minCents: 11_000_000n, maxCents: 12_000_000n, currency: 'USD' },
        rent: undefined,
        comparables: [],
        observations: undefined,
      },
    }),
  );

  function source(rows = [CONVERTED]) {
    return new GetSourceAppraisal({ appraisals: new StubAppraisalQuery(rows), directory });
  }

  it('returns the appraisal the property came from', async () => {
    const found = unwrap(await source().execute({ propertyId: PROPERTY_ID }, TEST_PRODUCER));
    expect(found).toEqual({
      id: APPRAISAL_ID,
      code: 'TAS0001',
      status: 'converted',
      appraiser: { id: APPRAISER_ID, name: 'Juan Gómez' },
      createdAt: CONVERTED.createdAt,
      sale: { minCents: 11_000_000n, maxCents: 12_000_000n, currency: 'USD' },
      rent: undefined,
      deletedAt: undefined,
    });
  });

  it('returns nothing for a property that did not come from an appraisal', async () => {
    expect(unwrap(await source([ITEM]).execute({ propertyId: PROPERTY_ID }, TEST_MANAGER))).toBe(
      undefined,
    );
  });

  it("hides another agent's appraisal without read-others", async () => {
    expect(
      unwrap(await source().execute({ propertyId: PROPERTY_ID }, TEST_OTHER_AGENT)),
    ).toBeUndefined();
    expect(unwrap(await source().execute({ propertyId: PROPERTY_ID }, TEST_MANAGER))).toMatchObject(
      { id: APPRAISAL_ID },
    );
  });

  it('rejects a user without appraisals:read and an invalid ID', async () => {
    expect(unwrapErr(await source().execute({ propertyId: PROPERTY_ID }, TEST_OUTSIDER))).toEqual({
      type: 'Forbidden',
    });
    expect(unwrapErr(await source().execute({ propertyId: 'nope' }, TEST_PRODUCER)).type).toBe(
      'InvalidInput',
    );
  });
});

describe('ListAppraisalHistory', () => {
  function history() {
    return new InMemoryAuditHistoryQuery([
      {
        id: 'h1',
        entityType: 'appraisal',
        entityId: APPRAISAL_ID,
        occurredAt: TEST_NOW,
        actorId: PRODUCER_ID,
        source: 'gestion',
        action: 'appraisal.created',
        changes: {
          status: { before: null, after: 'requested' },
          producerUserId: { before: null, after: PRODUCER_ID },
        },
      },
      {
        id: 'h2',
        entityType: 'property',
        entityId: APPRAISAL_ID,
        occurredAt: TEST_NOW,
        actorId: PRODUCER_ID,
        source: 'gestion',
        action: 'property.created',
        changes: {},
      },
    ]);
  }

  it('lists the entries of the appraisal with the author name', async () => {
    const list = new ListAppraisalHistory({
      appraisals: new StubAppraisalQuery([ITEM]),
      history: history(),
      directory,
      references: new InMemoryHistoryReferenceNames(),
    });
    const page = unwrap(await list.execute({ appraisalId: APPRAISAL_ID }, TEST_PRODUCER));
    expect(page.items).toEqual([
      expect.objectContaining({
        id: 'h1',
        action: 'appraisal.created',
        actor: { id: PRODUCER_ID, name: 'Camila Díaz' },
      }),
    ]);
  });

  it('names the producer it was assigned to', async () => {
    const list = new ListAppraisalHistory({
      appraisals: new StubAppraisalQuery([ITEM]),
      history: history(),
      directory,
      references: new InMemoryHistoryReferenceNames().set('user', PRODUCER_ID, 'Camila Díaz'),
    });
    const page = unwrap(await list.execute({ appraisalId: APPRAISAL_ID }, TEST_PRODUCER));
    expect(page.references).toEqual({ [PRODUCER_ID]: 'Camila Díaz' });
  });

  it("needs audit:read-others for someone else's appraisal", async () => {
    const list = new ListAppraisalHistory({
      appraisals: new StubAppraisalQuery([ITEM]),
      history: history(),
      directory,
      references: new InMemoryHistoryReferenceNames(),
    });
    const viewer = TEST_OTHER_AGENT;
    expect(unwrapErr(await list.execute({ appraisalId: APPRAISAL_ID }, viewer))).toEqual({
      type: 'AppraisalNotFound',
    });
    expect(unwrapErr(await list.execute({ appraisalId: APPRAISAL_ID }, TEST_APPRAISER))).toEqual({
      type: 'Forbidden',
    });
    unwrap(await list.execute({ appraisalId: APPRAISAL_ID }, TEST_MANAGER));
  });
});
