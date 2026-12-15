import { describe, expect, it, vi } from 'vitest';

import type { PortalExchange } from '../portal-traffic';

import { createMercadoLibreTraffic } from './mercadolibre-traffic';

function setup(transport: typeof fetch) {
  const rows: PortalExchange[] = [];
  const logger = { warn: vi.fn(), info: vi.fn(), error: vi.fn() };
  const traffic = createMercadoLibreTraffic(
    (row) => {
      rows.push(row);
      return Promise.resolve();
    },
    logger,
    transport,
  );
  return { traffic, rows, logger };
}
const base = 'https://api.mercadolibre.com';
describe('Mercado Libre traffic capture', () => {
  it('keeps inspectable listing data and the correlation ID without credentials or contacts', async () => {
    const payload = {
      id: 'MLA1234567890',
      status: 'closed',
      attributes: [{ id: 'PROPERTY_CODE', value_name: 'P0004' }],
      contact: { phone: 'private-phone' },
      nested: { token: 'private-token' },
    };
    const { traffic, rows } = setup(() =>
      Promise.resolve(Response.json(payload, { headers: { 'x-request-id': 'req-a' } })),
    );
    const response = await traffic.fetch(base + '/items?access_token=private-token', {
      method: 'POST',
      headers: { Authorization: 'Bearer private-auth' },
      body: JSON.stringify({
        title: 'Departamento',
        seller_contact: {
          email: 'private-email',
          country_code: '+549',
          phone: 'private-number',
          area_code2: '',
        },
        description: { plain_text: 'Hola example@test.com 11 4433 4455' },
        pictures: [{ source: 'https://example.com/private-url' }],
      }),
    });
    expect(await response.json()).toEqual(payload);
    await vi.waitFor(() => {
      expect(rows).toHaveLength(1);
    });
    expect(rows[0]).toMatchObject({
      status: 200,
      path: '/items',
      direction: 'api',
      method: 'POST',
      requestId: 'req-a',
    });
    expect(rows[0]?.references).toContain('MLA1234567890');
    expect(rows[0]?.request).toContain('+549');
    expect(rows[0]?.request).toContain('"area_code2": null');
    expect(rows[0]?.references).toContain('P0004');
    expect(rows[0]?.request).toContain('Departamento');
    expect(JSON.stringify(rows)).not.toMatch(/private-|example@test|4433/);
  });
  it('does not record OAuth or inquiry bodies, even if they contain fields used in listings', async () => {
    const { traffic, rows } = setup(() =>
      Promise.resolve(Response.json({ message: 'private-reply' })),
    );
    for (const path of [
      '/oauth/token',
      '/vis/users/123/leads/buyers',
      '/questions/1',
      '/quotations/2',
    ]) {
      await traffic.fetch(base + path, {
        method: 'POST',
        body: JSON.stringify({ title: 'private-body' }),
      });
    }
    expect(rows).toHaveLength(4);
    expect(JSON.stringify(rows)).not.toContain('private-');
  });
  it('saves the direction, item and acknowledgement of a notification', async () => {
    const { traffic, rows } = setup(vi.fn());
    const response = Response.json({ received: true });
    traffic.webhook(Date.now(), { topic: 'items', resource: '/items/MLA1234567890' }, response);
    expect(await response.json()).toEqual({ received: true });
    await vi.waitFor(() => {
      expect(rows).toHaveLength(1);
    });
    expect(rows[0]).toMatchObject({
      direction: 'webhook',
      status: 200,
      references: 'MLA1234567890',
    });
    expect(rows[0]?.response).toContain('received');
  });
  it('keeps the failed batch IDs and HTTP response but never its secret query string', async () => {
    const { traffic, rows } = setup(() =>
      Promise.resolve(Response.json({ error: 'forbidden' }, { status: 403 })),
    );
    const response = await traffic.fetch(
      base + '/items/bulk?ids=MLA1234567890,MLA9876543210&access_token=private-secret',
    );
    expect(response.status).toBe(403);
    await vi.waitFor(() => {
      expect(rows).toHaveLength(1);
    });
    expect(rows[0]?.references).toBe('MLA1234567890 MLA9876543210');
    expect(rows[0]?.response).toContain('forbidden');
    expect(JSON.stringify(rows)).not.toContain('private-secret');
  });
  it('preserves network exceptions and omits raw exception details', async () => {
    const error = new Error('private-url');
    const { traffic, rows } = setup(() => Promise.reject(error));
    await expect(traffic.fetch(base + '/items/MLA1234567890')).rejects.toBe(error);
    expect(rows[0]?.status).toBeNull();
    expect(JSON.stringify(rows)).not.toContain('private-url');
  });
  it('does not break writes when the log is unavailable', async () => {
    const logger = { warn: vi.fn(), info: vi.fn(), error: vi.fn() };
    const t = createMercadoLibreTraffic(
      () => Promise.reject(new Error('db')),
      logger,
      () => Promise.resolve(new Response(null, { status: 204 })),
    );
    expect((await t.fetch(base + '/items/validate')).status).toBe(204);
    await vi.waitFor(() => {
      expect(logger.warn).toHaveBeenCalled();
    });
  });
});
