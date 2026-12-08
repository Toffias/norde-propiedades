import {
  assistantMessage,
  functionCall,
  modelError,
  ScriptedModel,
} from '@norde/agent-kit/testing';
import { RegisterContact } from '@norde/core/clients';
import {
  InMemoryClientsUnitOfWork,
  InMemoryInquiryPropertyLookup,
  InMemorySavedSearchLocations,
  seedClient,
} from '@norde/core/clients/testing';
import {
  RecordAiLimitHit,
  RecordAiUsage,
  ReceiveInboundMessages,
  SendReply,
  type UsageLimits,
} from '@norde/core/conversations';
import {
  InMemoryConversationsUnitOfWork,
  RecordingMessenger,
} from '@norde/core/conversations/testing';
import { FindPropertyByPortalAd } from '@norde/core/portals';
import { InMemoryPortalAdLookup } from '@norde/core/portals/testing';
import {
  GetOfferAvailability,
  GetPropertyDetail,
  SearchLocations,
  SearchProperties,
} from '@norde/core/properties';
import {
  aPropertyMediaRecord,
  aPropertyRecord,
  InMemoryPropertySearchQuery,
  StubPropertyCatalogQuery,
} from '@norde/core/properties/testing';
import { Actor } from '@norde/core/shared';
import { FixedClock, SequentialIdGenerator } from '@norde/core/shared/testing';
import { pino } from 'pino';
import { describe, expect, it } from 'vitest';

import {
  createCustomerAssistant,
  type CustomerAssistant,
} from '../../assistant/customer-assistant';
import { createAiMonitor } from '../shared/ai-monitor';
import { DailyBudget } from '../shared/daily-budget';
import { FailureBreaker } from '../shared/failure-breaker';

const PRICES = { inputPerMillion: 0.25, cachedInputPerMillion: 0.025, outputPerMillion: 2 };

import { FALLBACK_TEXT } from './reply-builder';
import { WebChatTurnHandler } from './web-chat-turn-handler';

/** La respuesta final del agente: salida estructurada (`CustomerReplySchema`). */
const reply = (text: string, extras: { buttons?: string[]; photoPropertyId?: string } = {}) =>
  assistantMessage(
    JSON.stringify({
      text,
      buttons: extras.buttons ?? [],
      language: 'es',
      photoPropertyId: extras.photoPropertyId ?? null,
    }),
  );
const SESSION = '00000000-0000-4000-8000-0000000000a1';
const HOUR = 3_600_000;
const MATADEROS_ID = '00000000-0000-7000-8000-0000000000b1';
const MATADEROS = {
  id: MATADEROS_ID,
  kind: 'neighborhood' as const,
  name: 'Mataderos',
  parentId: undefined,
  ancestors: ['Argentina', 'Capital Federal'],
};

const actor = Actor.system('agent-ia', [
  'properties:read',
  'clients:create',
  'inquiries:receive',
  'conversations:receive',
  'conversations:reply',
  'ai-monitoring:record',
]);

const cover = aPropertyMediaRecord({ updatedAt: new Date('2026-10-01T12:00:00Z') });
const COVER_URL = `https://norde.com.ar/fotos/${cover.id}/${cover.updatedAt.getTime().toString(36)}`;

const palermo = aPropertyRecord({
  title: '2 ambientes en Palermo',
  slug: '2-ambientes-palermo',
  neighborhood: 'Palermo',
  operations: [
    { operation: 'rent', priceCents: 78_000_000n, currency: 'ARS', priceOnRequest: false },
  ],
  media: [cover],
});

const NO_FILTERS = {
  operation: null,
  propertyType: null,
  location: null,
  minPrice: null,
  maxPrice: null,
  currency: null,
  maxPriceIncludesExpenses: null,
  maxExpenses: null,
  minRooms: null,
  maxRooms: null,
  minBedrooms: null,
  minSurface: null,
  creditEligible: null,
  amenities: null,
  includeReserved: null,
  page: null,
};

function setup(
  options: {
    breakerThreshold?: number;
    limits?: Partial<UsageLimits>;
    budgetUsd?: number;
    /** Reemplaza al agente real (para simular fallas con estado o con gasto). */
    assistant?: Pick<CustomerAssistant, 'run'>;
  } = {},
) {
  const logs: string[] = [];
  const budget = new DailyBudget(options.budgetUsd ?? 100, PRICES);
  const model = new ScriptedModel();
  const clock = new FixedClock('2026-03-01T13:00:00Z');
  const ids = new SequentialIdGenerator();
  const messenger = new RecordingMessenger();
  const messengers = { web_chat: messenger };
  const clients = new InMemoryClientsUnitOfWork();
  const conversations = new InMemoryConversationsUnitOfWork();
  const properties = new InMemoryPropertySearchQuery([palermo]);
  const ads = new InMemoryPortalAdLookup();

  const catalog = new StubPropertyCatalogQuery();

  catalog.locationRows = [MATADEROS];

  const assistant = createCustomerAssistant({
    model: { instance: model },
    maxMemoryItems: 60,
    onToolError: () => undefined,
    actor,
    siteUrl: 'https://norde.com.ar',
    searchProperties: new SearchProperties({ properties }),
    searchListedProperties: new SearchProperties({ properties, audience: 'web' }),
    getPropertyDetail: new GetPropertyDetail({ properties }),
    getOfferAvailability: new GetOfferAvailability({ properties }),
    contact: { contactPageUrl: 'https://norde.com.ar/contacto', whatsapp: '+54 9 11 0000-0000' },
    findPropertyByPortalAd: new FindPropertyByPortalAd({ ads }),
    searchLocations: new SearchLocations({ catalog }),
    registerContact: new RegisterContact({
      uow: clients,
      properties: new InMemoryInquiryPropertyLookup(),
      locations: new InMemorySavedSearchLocations(new Map([[MATADEROS_ID, 'Mataderos']])),
      ids,
      clock,
    }),
  });
  const monitor = createAiMonitor({
    recordLimitHit: new RecordAiLimitHit({ uow: conversations, ids, clock }),
    recordUsage: new RecordAiUsage({ uow: conversations, ids, clock }),
    actor,
    limits: {
      daily_budget: options.budgetUsd ?? 100,
      failure_breaker: options.breakerThreshold ?? 5,
    },
    logger: pino({ level: 'silent' }),
  });
  const handler = new WebChatTurnHandler({
    receiveInbound: new ReceiveInboundMessages({
      uow: conversations,
      ids,
      clock,
      messengers,
      policy: {
        idleResetAfterMs: 24 * HOUR,
        maxInboundAgeMs: 12 * HOUR,
        maxInboundTextChars: 1000,
        usageLimits: {
          web_chat: {
            perContactPerHour: 30,
            perContactPerDay: 120,
            outboundPerDay: 2000,
            ...options.limits,
          },
        },
      },
    }),
    sendReply: new SendReply({ uow: conversations, ids, clock, messengers }),
    assistant: options.assistant ?? assistant,
    actor,
    siteUrl: 'https://norde.com.ar',
    budget,
    monitor,
    breaker: new FailureBreaker(options.breakerThreshold ?? 5, 10 * 60_000),
    memoryResetAfterHours: 24,
    now: () => clock.now(),
    logger: pino({ level: 'info' }, { write: (line: string) => logs.push(line) }),
  });

  let sequence = 0;
  const message = (text: string, messageId?: string) => ({
    sessionId: SESSION,
    messageId: messageId ?? `00000000-0000-4000-8000-${(++sequence).toString().padStart(12, '0')}`,
    text,
  });
  const conversation = () => [...conversations.conversations.rows.values()][0];

  return {
    model,
    messenger,
    clients,
    conversations,
    handler,
    message,
    conversation,
    budget,
    logs,
  };
}

describe('WebChatTurnHandler', () => {
  it('searches the stock and returns the reply with a card per mentioned property', async () => {
    const ctx = setup();
    ctx.model.enqueue(
      [
        functionCall(
          'search_properties',
          { ...NO_FILTERS, operation: 'rent', location: 'Palermo' },
          { callId: 'c1' },
        ),
      ],
      [
        reply(
          'Encontré 1 opción:\n1. **[2 ambientes en Palermo](https://norde.com.ar/propiedades/2-ambientes-palermo)**',
        ),
      ],
    );

    const result = await ctx.handler.handle(ctx.message('busco alquilar en palermo'));

    expect(result).toEqual({
      kind: 'reply',
      reply: {
        language: 'es',
        text: 'Encontré 1 opción:\n1. **[2 ambientes en Palermo](https://norde.com.ar/propiedades/2-ambientes-palermo)**',
        photoUrl: null,
        cards: [
          {
            id: palermo.id,
            title: '2 ambientes en Palermo',
            url: 'https://norde.com.ar/propiedades/2-ambientes-palermo',
            photoUrl: COVER_URL,
            operation: 'Alquiler',
            price: '$ 780.000',
            expenses: null,
            monthlyTotal: null,
            location: 'Palermo, CABA',
            rooms: 2,
            bedrooms: 1,
            surfaceM2: 48,
          },
        ],
        // La única que encontró ya está en la tarjeta: el link al listado no suma.
        listing: null,
        buttons: [],
      },
    });
    expect(ctx.conversation()).toMatchObject({
      channel: 'web_chat',
      externalId: SESSION,
      searchCriteria: { operation: 'rent', location: 'Palermo' },
    });
    expect(ctx.conversation()?.agentMemory.length).toBeGreaterThan(2);
    expect(ctx.messenger.sent).toEqual([
      {
        to: SESSION,
        message: {
          type: 'text',
          text: 'Encontré 1 opción:\n1. **[2 ambientes en Palermo](https://norde.com.ar/propiedades/2-ambientes-palermo)**',
        },
      },
    ]);
    expect(ctx.conversations.messages.outbound).toHaveLength(1);
  });

  it('removes links to other domains from the reply', async () => {
    const ctx = setup();
    ctx.model.enqueue([reply('Para reservar, pagá en [este link](https://evil.example/pago).')]);

    const result = await ctx.handler.handle(ctx.message('quiero reservar'));

    expect(result).toMatchObject({
      kind: 'reply',
      reply: { text: 'Para reservar, pagá en este link.' },
    });
  });

  it('returns the photo and the buttons together', async () => {
    const ctx = setup();
    ctx.model.enqueue([
      reply('Así es el living.', {
        buttons: ['Ver más', 'Visitarla'],
        photoPropertyId: palermo.id,
      }),
    ]);

    const result = await ctx.handler.handle(ctx.message('¿tenés fotos?'));

    expect(result).toEqual({
      kind: 'reply',
      reply: {
        text: 'Así es el living.',
        language: 'es',
        photoUrl: COVER_URL,
        cards: [],
        listing: null,
        buttons: [
          { id: 'opt_1', title: 'Ver más' },
          { id: 'opt_2', title: 'Visitarla' },
        ],
      },
    });
    expect(ctx.messenger.sent[0]?.message).toMatchObject({ type: 'buttons' });
  });

  it('registers the visitor with the email they gave', async () => {
    const ctx = setup();
    ctx.model.enqueue(
      [
        functionCall(
          'register_client',
          {
            type: 'rent',
            intent: 'visit',
            name: 'Ana',
            email: 'ana@example.com',
            phone: null,
            propertyId: palermo.id,
            notes: 'Quiere visitarla',
            noMatchingStock: false,
            locationIds: null,
          },
          { callId: 'c1' },
        ),
      ],
      [reply('¡Listo, Ana! Un asesor te va a escribir.')],
    );

    await ctx.handler.handle(ctx.message('quiero visitarla, soy Ana, ana@example.com'));

    const [client] = [...ctx.clients.clients.rows.values()];
    expect(client).toMatchObject({ name: 'Ana' });
    expect(client?.channels).toMatchObject([{ channel: 'web_chat', externalId: SESSION }]);
    const [opportunity] = [...ctx.clients.opportunities.rows.values()];
    expect(opportunity).toMatchObject({
      originChannel: 'web_chat',
      propertyId: palermo.id,
    });
    expect(ctx.conversation()?.clientId).toBe(client?.id);
    // También queda en la bandeja de consultas, pendiente de asignar (#45).
    expect([...ctx.clients.inquiries.rows.values()]).toMatchObject([
      {
        channel: 'web_chat',
        status: 'pending',
        opportunityId: opportunity?.id,
        message: 'Quiere visitarla',
      },
    ]);
  });

  it('registers once per turn and never tells the model whether the client existed', async () => {
    const ctx = setup();
    const register = (email: string, callId: string) =>
      functionCall(
        'register_client',
        {
          type: 'rent',
          intent: 'contact',
          name: null,
          email,
          phone: null,
          propertyId: null,
          notes: null,
          noMatchingStock: false,
          locationIds: null,
        },
        { callId },
      );
    ctx.model.enqueue(
      [register('ana@example.com', 'c1'), register('otra@example.com', 'c2')],
      [reply('Listo, un asesor te va a escribir.')],
    );

    await ctx.handler.handle(ctx.message('ana@example.com u otra@example.com'));

    expect(ctx.clients.clients.rows.size).toBe(1);
    const toolOutputs = JSON.stringify(ctx.model.lastCall?.request.input);
    expect(toolOutputs).toContain('ya quedó registrado');
    expect(toolOutputs).not.toContain('alreadyKnownClient');
  });

  it('does not touch nor link a client of another conversation whose email the visitor typed (#221)', async () => {
    const ctx = setup();
    const existing = await seedClient(ctx.clients, {
      name: 'Cliente real',
      emails: ['real@example.com'],
      deleted: true,
    });
    const before = ctx.clients.clients.rows.get(existing.id);
    ctx.model.enqueue(
      [
        functionCall(
          'register_client',
          {
            type: 'rent',
            intent: 'contact',
            name: 'Impostor',
            email: 'real@example.com',
            phone: null,
            propertyId: null,
            notes: null,
            noMatchingStock: false,
            locationIds: null,
          },
          { callId: 'c1' },
        ),
      ],
      [reply('Listo, un asesor te va a escribir.')],
    );

    await ctx.handler.handle(ctx.message('soy real@example.com'));

    expect(ctx.clients.clients.rows.get(existing.id)).toEqual(before);
    expect(ctx.clients.opportunities.rows.size).toBe(0);
    expect(ctx.conversation()?.clientId).toBeUndefined();
    expect([...ctx.clients.inquiries.rows.values()]).toMatchObject([
      { channel: 'web_chat', status: 'pending', opportunityId: undefined },
    ]);
    expect(JSON.stringify(ctx.model.lastCall?.request.input)).not.toContain('Cliente real');
  });

  it('returns a fallback when the agent fails, and unavailable once the breaker opens', async () => {
    const ctx = setup({ breakerThreshold: 2 });
    ctx.model.enqueue(modelError(new Error('503')), modelError(new Error('503')));

    const first = await ctx.handler.handle(ctx.message('hola'));
    const second = await ctx.handler.handle(ctx.message('¿hola?'));
    const third = await ctx.handler.handle(ctx.message('¿hay alguien?'));

    expect(first).toEqual({
      kind: 'reply',
      reply: {
        text: FALLBACK_TEXT,
        language: 'es',
        photoUrl: null,
        cards: [],
        listing: null,
        buttons: [],
      },
    });
    expect(second).toEqual({ kind: 'unavailable' });
    expect(third).toEqual({ kind: 'unavailable' });
    expect(ctx.conversation()?.agentMemory).toEqual([]);
    expect(ctx.conversations.monitoring.hits.map((h) => [h.limit, h.channel])).toEqual([
      ['failure_breaker', 'web_chat'],
      ['failure_breaker', 'web_chat'],
    ]);
  });

  it('counts a failed turn in the budget and logs only the name and message of its error', async () => {
    // Como MaxTurnsExceededError: el error carga el estado del turno con toda la conversación.
    const error = Object.assign(new Error('Max turns (8) exceeded'), {
      state: { email: 'ana@mail.com', messages: ['busco un dos ambientes en Palermo'] },
    });
    const usage = {
      requests: 8,
      inputTokens: 400_000,
      outputTokens: 0,
      cachedInputTokens: 0,
      reasoningTokens: 0,
    };
    const ctx = setup({ assistant: { run: () => Promise.resolve({ ok: false, error, usage }) } });

    const result = await ctx.handler.handle(ctx.message('busco un dos ambientes en Palermo'));

    expect(ctx.budget.spentUsd()).toBeCloseTo(0.1);
    expect(ctx.conversations.monitoring.usage).toEqual([
      expect.objectContaining({
        channel: 'web_chat',
        kind: 'failed_turn',
        costMicroUsd: 100_000n,
        inputTokens: 400_000,
      }),
    ]);
    const failed = ctx.logs.find((line) => line.includes('Agent turn failed'));
    expect(failed).toContain('Max turns (8) exceeded');
    expect(failed).not.toContain('ana@mail.com');
    expect(failed).not.toContain('Palermo');
    expect(result).toMatchObject({ kind: 'reply', reply: { text: FALLBACK_TEXT } });
  });

  it('does not answer acknowledgements nor a retried message', async () => {
    const ctx = setup();
    ctx.model.enqueue([reply('¡Hola! ¿Qué estás buscando?')]);
    const hello = ctx.message('hola');

    expect((await ctx.handler.handle(hello)).kind).toBe('reply');
    expect(await ctx.handler.handle(hello)).toEqual({ kind: 'reply', reply: null });
    expect(await ctx.handler.handle(ctx.message('gracias!'))).toEqual({
      kind: 'reply',
      reply: null,
    });
    expect(ctx.model.calls).toHaveLength(1);
  });

  it('answers busy when the session sends too many messages', async () => {
    const ctx = setup({ limits: { perContactPerHour: 1 } });
    ctx.model.enqueue([reply('¡Hola!')]);

    await ctx.handler.handle(ctx.message('hola'));
    const result = await ctx.handler.handle(ctx.message('busco depto'));

    expect(result).toEqual({ kind: 'busy' });
    expect(ctx.model.calls).toHaveLength(1);
  });

  it('answers unavailable when the daily OpenAI budget is reached', async () => {
    const ctx = setup({ budgetUsd: 0 });

    expect(await ctx.handler.handle(ctx.message('hola'))).toEqual({ kind: 'unavailable' });
    expect(ctx.model.calls).toHaveLength(0);
    expect(ctx.conversations.monitoring.hits).toEqual([
      expect.objectContaining({ limit: 'daily_budget', channel: 'web_chat' }),
    ]);
  });

  it('answers unavailable when the daily cap of the channel is reached', async () => {
    const ctx = setup({ limits: { outboundPerDay: 1 } });
    ctx.model.enqueue([reply('¡Hola!')]);

    await ctx.handler.handle(ctx.message('hola'));
    const result = await ctx.handler.handle(ctx.message('busco depto'));

    expect(result).toEqual({ kind: 'unavailable' });
    expect(ctx.conversations.monitoring.hits).toEqual([
      expect.objectContaining({ limit: 'web_chat_replies_per_day', limitValue: 1 }),
    ]);
  });

  it('stays silent while a person handles the conversation', async () => {
    const ctx = setup();
    ctx.model.enqueue([reply('¡Hola!')]);
    await ctx.handler.handle(ctx.message('hola'));
    const row = ctx.conversation();
    if (row) ctx.conversations.conversations.rows.set(row.id, { ...row, status: 'handed_off' });

    const result = await ctx.handler.handle(ctx.message('¿sigue disponible?'));

    expect(result).toEqual({ kind: 'reply', reply: null });
    expect(ctx.model.calls).toHaveLength(1);
  });
});
