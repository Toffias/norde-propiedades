import { describe, expect, it, vi } from 'vitest';

import type { PortalExchange } from '../portal-traffic';

import { createZonapropTraffic } from './zonaprop-traffic';

const BASE = 'https://api-zp-open.navent.com';
const CODE = '01890a5d1234567890ab0123456789ab';

function setup(transport: typeof fetch) {
  const rows: PortalExchange[] = [];
  const traffic = createZonapropTraffic(
    (row) => {
      rows.push(row);
      return Promise.resolve();
    },
    { warn: vi.fn(), info: vi.fn(), error: vi.fn() },
    transport,
  );
  const saved = async (count = 1) => {
    await vi.waitFor(() => {
      expect(rows).toHaveLength(count);
    });
    return rows;
  };
  return { traffic, saved };
}

describe('Zonaprop traffic capture', () => {
  it('keeps what was sent and answered for a listing, without the token, contacts or photo URLs', async () => {
    const answer = {
      idAviso: 55512345,
      codigoAviso: CODE,
      estado: 'ONLINE',
      errors: [
        {
          messageCode: 'WARN-0104',
          messageText: 'El telefono 5491144332211 es invalido (secret-token-1234)',
        },
      ],
    };
    const { traffic, saved } = setup(() => Promise.resolve(Response.json(answer)));
    const response = await traffic.fetch(
      `${BASE}/v1/inmobiliarias/123/avisos/${CODE}?access_token=secret-token-1234`,
      {
        method: 'PUT',
        body: JSON.stringify({
          codigoAviso: CODE,
          claveReferencia: 'P0004',
          titulo: 'Departamento en Belgrano',
          publicador: {
            nombreDeContacto: 'private-name',
            emailDeContacto: 'private@example.test',
            telefonoDeContacto: '011 4433-2211',
          },
          localizacion: { latitud: '-34.56789123', longitud: '-58.45678912' },
          precios: [{ operacion: 'VENTA', monto: '150000000', moneda: 'ARS' }],
          multimedia: { imagenes: [{ urlImagenOriginal: 'https://s3.test/private?sig=1' }] },
        }),
      },
    );
    expect(await response.json()).toEqual(answer);

    const [row] = await saved();
    expect(row).toMatchObject({ direction: 'api', method: 'PUT', status: 200 });
    expect(row?.references).toBe(`${CODE} P0004 55512345`);
    for (const kept of ['Departamento en Belgrano', '150000000', '-34.56789123', '### ####-####']) {
      expect(row?.request).toContain(kept);
    }
    expect(row?.response).toContain('WARN-0104');
    expect(JSON.stringify(row)).not.toMatch(/private|secret-token|4433/);
  });

  it('shows which messages arrived, and whether a contact came empty, but not who wrote or what', async () => {
    const { traffic, saved } = setup(() =>
      Promise.resolve(
        Response.json({
          total: 1,
          content: [
            {
              idMensaje: 236161673,
              codigoAviso: CODE,
              nombre: 'private-name',
              email: 'private@example.test',
              telefono: null,
              textoMensaje: 'private-text',
            },
          ],
        }),
      ),
    );
    await traffic.fetch(
      `${BASE}/v1/inmobiliarias/123/mensajes?fromDate=20261201&access_token=secret-token-1234`,
    );
    const [row] = await saved();
    expect(row?.request).toContain('20261201');
    expect(row?.response).toContain('236161673');
    expect(row?.response).toContain('"telefono": null');
    expect(row?.references).toBe(CODE);
    expect(JSON.stringify(row)).not.toMatch(/private|secret-token/);
  });

  it('records the login without its credentials or the token', async () => {
    const { traffic, saved } = setup(() =>
      Promise.resolve(Response.json({ access_token: 'private-token', expires_in: 3600 })),
    );
    await traffic.fetch(`${BASE}/v1/application/login?client_id=private-id&client_secret=private`, {
      method: 'POST',
    });
    const [row] = await saved();
    expect(row).toMatchObject({ path: '/v1/application/login', status: 200 });
    expect(JSON.stringify(row)).not.toContain('private');
  });

  it('hides the callback secret that Norde configures in Zonaprop', async () => {
    const { traffic, saved } = setup(() => Promise.resolve(new Response(null, { status: 204 })));
    await traffic.fetch(`${BASE}/v1/configuracion/callbacks`, {
      method: 'PUT',
      body: JSON.stringify({ authorizationHeaderValue: 'private', lenguajeCallbackBody: 'ES' }),
    });
    const [row] = await saved();
    expect(row?.request).toContain('"lenguajeCallbackBody": "ES"');
    expect(JSON.stringify(row)).not.toContain('private');
  });

  it('keeps the event and the listing of a callback, never the contact', async () => {
    const { traffic, saved } = setup(vi.fn());
    traffic.webhook(
      Date.now(),
      {
        tipoEvento: 'CONTACTO_MENSAJE',
        idMensaje: 236161673,
        referencia: 'P0004',
        nombre: 'private-name',
        email: 'private@example.test',
        mensaje: 'private-text',
        message: 'private-text',
      },
      Response.json({ received: true }),
    );
    const [row] = await saved();
    expect(row).toMatchObject({ direction: 'webhook', status: 200, references: 'P0004' });
    expect(row?.request).toContain('CONTACTO_MENSAJE');
    expect(row?.response).toContain('received');
    expect(JSON.stringify(row)).not.toContain('private');
  });

  it('records a request without an answer and keeps its error', async () => {
    const error = new Error('timeout');
    const { traffic, saved } = setup(() => Promise.reject(error));
    await expect(traffic.fetch(`${BASE}/v1/inmobiliarias`)).rejects.toBe(error);
    expect((await saved())[0]?.status).toBeNull();
  });
});
