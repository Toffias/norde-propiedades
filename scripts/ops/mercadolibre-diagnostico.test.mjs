import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { diagnose } from './mercadolibre-diagnostico.mjs';

const SELLER = '3773207548';
const ITEM = 'MLA4304270074';

function mockApi(routes) {
  const requests = [];
  const fetch = async (input, init) => {
    const url = new URL(input);
    assert.equal(url.hostname, 'api.mercadolibre.com');
    assert.equal(init.redirect, 'error');
    const methodPath = `${init.method} ${url.pathname}${url.search}`;
    requests.push({
      methodPath,
      body: init.body === undefined ? undefined : JSON.parse(init.body),
    });
    if (methodPath === 'GET /users/me')
      return Response.json({ id: Number(SELLER), site_id: 'MLA' });
    assert(methodPath in routes, `Solicitud inesperada: ${methodPath}`);
    return routes[methodPath](requests.at(-1)?.body);
  };
  return { fetch, token: 'test-token', requests };
}

async function jsonFixture(t, payload) {
  const directory = await mkdtemp(join(tmpdir(), 'norde-ml-poc-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'input.json');
  await writeFile(path, JSON.stringify(payload));
  return path;
}

test('devuelve el estado del aviso aunque Mercado Libre responda 404 para los paquetes', async () => {
  const api = mockApi({
    [`GET /items/${ITEM}`]: () =>
      Response.json({
        seller_id: Number(SELLER),
        status: 'payment_required',
        pictures: [{ id: 'picture' }],
      }),
    [`GET /users/${SELLER}/classifieds_promotion_packs?package_content=ALL&status=active`]: () =>
      Response.json({ error: 'not_found', message: 'raw response' }, { status: 404 }),
  });
  const result = await diagnose(['item', SELLER, ITEM], api);
  assert.equal(result.item.status, 'payment_required');
  assert.deepEqual(result.item.pictureIds, ['picture']);
  assert.equal(result.packages.http, 404);
  assert.equal(result.packages.error, 'not_found');
  assert.doesNotMatch(JSON.stringify(result), /raw response/);
});

test('verifica el vendedor antes de consultar el aviso o enviar un diagnóstico', async () => {
  const api = mockApi({});
  await assert.rejects(diagnose(['item', '1', ITEM], api), /OAuth no corresponde/);
  assert.deepEqual(
    api.requests.map(({ methodPath }) => methodPath),
    ['GET /users/me'],
  );
});

test('envía el JSON exacto al validador sin crear un aviso y acepta el 204', async (t) => {
  const payload = { title: 'Departamento de prueba', listing_type_id: 'silver' };
  const path = await jsonFixture(t, payload);
  const api = mockApi({
    'POST /items/validate': (body) => {
      assert.deepEqual(body, payload);
      return new Response(null, { status: 204 });
    },
  });
  assert.equal((await diagnose(['validar', SELLER, path], api)).http, 204);
  assert.equal(api.requests.length, 2);
});

test('diagnostica el mismo rol de imagen y conserva los códigos de ambas versiones', async (t) => {
  const path = await jsonFixture(t, {
    category_id: 'MLA1473',
    picture_type: 'thumbnail',
    withWatermark: { picture_id: 'marked' },
    withoutWatermark: { picture_url: 'https://example.com/clean.jpg' },
  });
  const api = mockApi({
    'POST /moderations/pictures/diagnostic': (body) => {
      assert.deepEqual(body.context, { category_id: 'MLA1473', picture_type: 'thumbnail' });
      const marked = body.picture_id === 'marked';
      return Response.json({
        id: marked ? '1' : '2',
        diagnostics: [
          {
            picture_type: 'thumbnail',
            action: marked ? 'diagnostic' : 'empty',
            detections: marked ? [{ name: 'watermark' }] : [],
          },
        ],
      });
    },
  });
  const result = await diagnose(['fotos', SELLER, path], api);
  assert.deepEqual(result.withWatermark.diagnostics[0].detections, ['watermark']);
  assert.deepEqual(result.withoutWatermark.diagnostics[0].detections, []);
  assert.equal(api.requests.length, 3);
});

test('observa el aviso con lecturas directas y emite solo el primero, los cambios y el último', async () => {
  let clock = Date.parse('2026-12-11T02:50:00.000Z');
  const states = ['not_yet_active', 'active', 'active', 'closed'];
  let read = 0;
  const api = mockApi({
    [`GET /items/${ITEM}`]: () => {
      const status = read === 0 ? 'not_yet_active' : states[Math.min(read - 1, states.length - 1)];
      read += 1;
      if (read === 3) throw new TypeError('fetch failed');
      return Response.json(
        { id: ITEM, seller_id: Number(SELLER), status, sub_status: [], tags: [] },
        { headers: { 'x-request-id': `req-${read}` } },
      );
    },
  });
  const lines = [];
  const result = await diagnose(['observar', SELLER, ITEM, '2', '30'], {
    ...api,
    now: () => new Date(clock),
    sleep: async (ms) => {
      clock += ms;
    },
    emit: (line) => lines.push(line),
  });

  assert.equal(result.reads, 5);
  assert.deepEqual(
    lines.map(({ change, status, networkError }) => [
      change,
      status ?? null,
      networkError ?? false,
    ]),
    [
      ['first', 'not_yet_active', false],
      ['changed', null, true],
      ['changed', 'active', false],
      ['changed', 'closed', false],
      ['last', 'closed', false],
    ],
  );
  assert.equal(lines[0].at, '2026-12-11T02:50:00.000Z');
  assert.equal(lines[0].requestId, 'req-2');
  assert(api.requests.every(({ methodPath }) => methodPath.startsWith('GET ')));
});

test('rechaza observar un aviso de otro vendedor o con parámetros fuera de rango', async () => {
  const api = mockApi({
    [`GET /items/${ITEM}`]: () => Response.json({ id: ITEM, seller_id: 1, status: 'active' }),
  });
  await assert.rejects(diagnose(['observar', SELLER, ITEM], api), /otro vendedor/);
  await assert.rejects(diagnose(['observar', SELLER, ITEM, '0'], api), /Usá/);
  await assert.rejects(diagnose(['observar', SELLER, ITEM, '20', '1'], api), /Usá/);
});
