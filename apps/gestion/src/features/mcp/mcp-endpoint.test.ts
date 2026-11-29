import { AmountSchema } from '@norde/core/properties/contracts';
import { Actor, err, ok } from '@norde/core/shared';
import { pino } from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { bearerMatches, createMcpEndpoint, type McpActorProblem } from './mcp-endpoint';
import { defineTool, type McpToolContext, type McpUseCases } from './tool';
import { PROPERTY_TOOLS } from './tools/property-tools';

vi.mock('server-only', () => ({}));

const TOKEN = 'a-long-mcp-token-of-at-least-32-characters';
const URL = 'http://localhost:3001/api/mcp';
const USER_ID = '0199c3a0-0000-7000-8000-0000000000aa';
const PROPERTY_ID = '0199c3a0-0000-7000-8000-000000000001';

/** Las tools de prueba no usan casos de uso. */
const NO_USE_CASES = {} as unknown as McpUseCases;

const seen: { input: unknown; context: McpToolContext }[] = [];

const ECHO = defineTool({
  name: 'echo_price',
  title: 'Echo',
  description: 'Devuelve el precio en centavos, para probar el endpoint.',
  input: z.object({ propertyId: z.uuid(), price: AmountSchema }),
  readOnly: true,
  run: (input, context) => {
    seen.push({ input, context });
    return Promise.resolve(ok({ propertyId: input.propertyId, priceCents: input.price }));
  },
});

const MISSING = defineTool({
  name: 'missing_property',
  title: 'Missing',
  description: 'Siempre devuelve un error esperado, para probar el endpoint.',
  input: z.object({}),
  run: () => Promise.resolve(err({ type: 'PropertyNotFound' })),
});

const BROKEN = defineTool({
  name: 'broken_tool',
  title: 'Broken',
  description: 'Siempre tira una excepción, para probar el endpoint.',
  input: z.object({}),
  run: () => Promise.reject(new Error('boom with a secret phone +5491100000000')),
});

function setup(
  options: {
    problem?: McpActorProblem;
    rejectedPerMinute?: number;
    useCases?: McpUseCases;
    tools?: typeof PROPERTY_TOOLS;
  } = {},
) {
  const clock = { now: 0 };
  const logs: { level: string; object: Record<string, unknown> }[] = [];
  const logger = {
    error: (object: Record<string, unknown>) => logs.push({ level: 'error', object }),
    warn: (object: Record<string, unknown>) => logs.push({ level: 'warn', object }),
  };
  const actor = Actor.user(USER_ID, ['properties:read']);
  const handle = createMcpEndpoint({
    token: TOKEN,
    rejectedPerMinute: options.rejectedPerMinute ?? 10,
    tools: options.tools ?? [ECHO, MISSING, BROKEN],
    resolveActor: () =>
      Promise.resolve(
        options.problem ? { ok: false, problem: options.problem } : { ok: true, actor },
      ),
    useCases: () => options.useCases ?? NO_USE_CASES,
    logger,
    now: () => clock.now,
  });
  let id = 0;
  const rpc = (
    method: string,
    params: Record<string, unknown> = {},
    token: string | null = TOKEN,
    ip = '203.0.113.7',
  ) =>
    handle(
      new Request(URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2025-06-18',
          'x-forwarded-for': ip,
          ...(token === null ? {} : { authorization: `Bearer ${token}` }),
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
      }),
    );
  return { rpc, clock, logs, actor };
}

/** El cuerpo JSON-RPC, venga como JSON o como un evento SSE. */
async function rpcBody(response: Response): Promise<{ result?: unknown; error?: unknown }> {
  const text = await response.text();
  const data = text.includes('data:')
    ? text
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice('data:'.length).trim())
        .join('')
    : text;
  return z.object({ result: z.unknown(), error: z.unknown() }).partial().parse(JSON.parse(data));
}

const ToolResultSchema = z.object({
  isError: z.boolean().optional(),
  content: z.array(z.object({ type: z.literal('text'), text: z.string() })),
});

async function toolResult(response: Response) {
  const body = await rpcBody(response);
  const result = ToolResultSchema.parse(body.result);
  const json: unknown = JSON.parse(result.content[0]?.text ?? '');
  return { isError: result.isError ?? false, json };
}

describe('bearerMatches', () => {
  it('accepts only the exact token', () => {
    expect(bearerMatches(`Bearer ${TOKEN}`, TOKEN)).toBe(true);
    expect(bearerMatches(`bearer ${TOKEN}`, TOKEN)).toBe(true);
    expect(bearerMatches(`Bearer ${TOKEN}x`, TOKEN)).toBe(false);
    expect(bearerMatches(TOKEN, TOKEN)).toBe(false);
    expect(bearerMatches(null, TOKEN)).toBe(false);
    expect(bearerMatches('Bearer ', TOKEN)).toBe(false);
  });
});

describe('createMcpEndpoint', () => {
  it('rejects a request without the token', async () => {
    const { rpc } = setup();

    const missing = await rpc('tools/list', {}, null);
    const wrong = await rpc('tools/list', {}, 'not-the-token-at-all-but-long-enough');

    expect(missing.status).toBe(401);
    expect(missing.headers.get('www-authenticate')).toBe('Bearer');
    expect(wrong.status).toBe(401);
  });

  it('blocks an IP after too many rejections, without blocking others', async () => {
    const { rpc, clock } = setup({ rejectedPerMinute: 2 });

    await rpc('tools/list', {}, null);
    await rpc('tools/list', {}, null);

    expect((await rpc('tools/list')).status).toBe(429);
    expect((await rpc('tools/list', {}, TOKEN, '198.51.100.1')).status).toBe(200);
    clock.now = 60_000;
    expect((await rpc('tools/list')).status).toBe(200);
  });

  it.each<McpActorProblem>(['UserNotFound', 'UserSuspended'])(
    'refuses when the configured user is %s',
    async (problem) => {
      const { rpc } = setup({ problem });

      expect((await rpc('tools/list')).status).toBe(403);
    },
  );

  it('lists the tools with their JSON Schema and hints', async () => {
    const { rpc } = setup();

    const body = await rpcBody(await rpc('tools/list'));
    const { tools } = z
      .object({
        tools: z.array(
          z.object({
            name: z.string(),
            inputSchema: z.record(z.string(), z.unknown()),
            annotations: z.object({ readOnlyHint: z.boolean() }).partial().optional(),
          }),
        ),
      })
      .parse(body.result);

    expect(tools.map((tool) => tool.name)).toEqual([
      'echo_price',
      'missing_property',
      'broken_tool',
    ]);
    const echo = tools[0];
    expect(echo?.annotations?.readOnlyHint).toBe(true);
    expect(echo?.inputSchema).toMatchObject({
      type: 'object',
      properties: { price: { type: 'string' } },
    });
  });

  it('runs a tool as the configured user, with amounts in cents and serialized as text', async () => {
    const { rpc, actor } = setup();
    seen.length = 0;

    const result = await toolResult(
      await rpc('tools/call', {
        name: 'echo_price',
        arguments: { propertyId: PROPERTY_ID, price: '150000' },
      }),
    );

    expect(result).toEqual({
      isError: false,
      json: { propertyId: PROPERTY_ID, priceCents: '15000000' },
    });
    expect(seen[0]?.context.actor).toBe(actor);
    expect(seen[0]?.input).toEqual({ propertyId: PROPERTY_ID, price: 15_000_000n });
  });

  it('returns an expected error as a tool error with its type', async () => {
    const { rpc } = setup();

    const result = await toolResult(
      await rpc('tools/call', { name: 'missing_property', arguments: {} }),
    );

    expect(result).toEqual({ isError: true, json: { error: { type: 'PropertyNotFound' } } });
  });

  it('rejects arguments that break the contract without running the tool', async () => {
    const { rpc } = setup();
    seen.length = 0;

    const response = await rpc('tools/call', {
      name: 'echo_price',
      arguments: { propertyId: 'nope', price: '1.500.000' },
    });
    const body = await rpcBody(response);

    expect(seen).toHaveLength(0);
    const failed = body.error !== undefined || ToolResultSchema.parse(body.result).isError === true;
    expect(failed).toBe(true);
  });

  it('logs an unexpected exception without the input and answers a generic error', async () => {
    const { rpc, logs } = setup();

    const result = await toolResult(
      await rpc('tools/call', { name: 'broken_tool', arguments: {} }),
    );

    expect(result).toEqual({ isError: true, json: { error: { type: 'Unexpected' } } });
    expect(logs.find((log) => log.level === 'error')?.object).toMatchObject({
      tool: 'broken_tool',
    });
    expect(JSON.stringify(result)).not.toContain('5491100000000');
  });

  it('calls the matching use case with the parsed contract', async () => {
    const execute = vi.fn(() => Promise.resolve(ok({ items: [], total: 0 })));
    // Casos de uso recortados: la tool solo usa `listPanelProperties`.
    const useCases = { properties: { listPanelProperties: { execute } } } as unknown as McpUseCases;
    const { rpc, actor } = setup({ useCases, tools: PROPERTY_TOOLS });

    const result = await toolResult(
      await rpc('tools/call', {
        name: 'search_properties',
        arguments: { page: 2, pageSize: 25, currency: 'USD', minPrice: '100000' },
      }),
    );

    expect(result).toEqual({ isError: false, json: { items: [], total: 0 } });
    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({ page: 2, pageSize: 25, currency: 'USD', minPrice: 10_000_000n }),
      actor,
    );
  });
});

describe('logger', () => {
  it('accepts the app logger', () => {
    // El logger de la app (pino) cumple la interfaz que pide el endpoint.
    const logger = pino({ level: 'silent' });
    expect(() =>
      createMcpEndpoint({
        token: TOKEN,
        rejectedPerMinute: 1,
        tools: [],
        resolveActor: () => Promise.resolve({ ok: false, problem: 'UserNotFound' }),
        useCases: () => NO_USE_CASES,
        logger,
        now: () => 0,
      }),
    ).not.toThrow();
  });
});
