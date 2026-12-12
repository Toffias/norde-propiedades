import { describe, expect, it, vi } from 'vitest';
import { useTestDatabase } from '../../test/database';
import { mercadoLibreTraffic } from '../db/schema';
import { purgePlatformTables } from '../jobs/platform-housekeeping';
import { mercadoLibreTrafficStore } from './mercadolibre-traffic-store';

const db = useTestDatabase();
describe('Mercado Libre history', () => {
  it('filters by item, failure and direction, reads details on demand and purges old traffic', async () => {
    const store = mercadoLibreTrafficStore(db, { warn: vi.fn(), info: vi.fn(), error: vi.fn() });
    const row = {
      method: 'POST',
      path: '/items',
      direction: 'api',
      status: 201,
      request: '{}',
      response: '{}',
      durationMs: 43,
      references: 'MLA1234567890',
      occurredAt: new Date(),
    };
    const inserted = await db
      .insert(mercadoLibreTraffic)
      .values([
        row,
        { ...row, status: null, references: 'P0006' },
        { ...row, occurredAt: new Date(Date.now() - 15 * 86400000) },
      ])
      .returning();
    store.webhook(
      Date.now(),
      { topic: 'items', resource: '/items/MLA1234567890' },
      Response.json({ received: true }),
    );
    const input = { q: '', page: 1, kind: '', selected: '' };
    await vi.waitFor(async () => {
      expect((await store.list(input)).total).toBe(3);
    });
    const result = await store.list({
      ...input,
      q: 'mla1234567890',
      selected: inserted[0]?.id ?? '',
    });
    expect(result).toMatchObject({
      total: 2,
      errors: 0,
      webhooks: 1,
      detail: { path: '/items', response: '{}' },
    });
    expect(result.rows[0]).not.toHaveProperty('response');
    expect(
      await store.list({ ...input, kind: 'errors', selected: inserted[0]?.id ?? '' }),
    ).toMatchObject({ total: 1, errors: 1, detail: undefined });
    expect((await store.list({ ...input, kind: 'writes' })).total).toBe(2);
    expect((await store.list({ ...input, kind: 'webhook' })).total).toBe(1);
    expect((await store.list({ ...input, page: 2 })).rows).toEqual([]);
    expect((await purgePlatformTables(db, new Date())).mercadoLibreTraffic).toBe(1);
  });
});
