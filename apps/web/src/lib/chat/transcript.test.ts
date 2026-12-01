import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  isTranscriptInactive,
  loadLastActivity,
  loadTranscript,
  loadDraft,
  saveDraft,
  saveLastActivity,
  saveTranscript,
  type ChatEntry,
} from './transcript';

const store = new Map<string, string>();
const session = new Map<string, string>();

function storage(map: Map<string, string>) {
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => map.set(key, value),
    removeItem: (key: string) => map.delete(key),
  };
}

beforeEach(() => {
  Object.assign(globalThis, {
    window: { localStorage: storage(store), sessionStorage: storage(session) },
  });
});

afterEach(() => {
  store.clear();
  session.clear();
});

const entry: ChatEntry = {
  id: 'a1',
  role: 'assistant',
  text: 'Mirá esta opción',
  language: 'en',
  photoUrl: null,
  cards: [
    {
      id: 'p1',
      title: '2 ambientes en Palermo',
      url: 'https://norde.com.ar/propiedades/2-ambientes-palermo',
      photoUrl: null,
      operation: 'Alquiler',
      price: '$ 780.000',
      expenses: '$ 50.000',
      monthlyTotal: '$ 830.000',
      location: 'Palermo, CABA',
      rooms: 2,
      bedrooms: 1,
      surfaceM2: 48,
    },
  ],
  listingUrl: '/propiedades?operacion=alquiler&zona=Palermo',
  listingOmits: ['tope de expensas'],
  buttons: [],
  error: false,
  busy: false,
};

describe('transcript', () => {
  it('remembers the entries with their property cards', () => {
    saveTranscript([entry]);
    expect(loadTranscript()).toEqual([entry]);
  });

  it('reads entries saved before the cards existed', () => {
    const {
      cards: _cards,
      listingUrl: _listingUrl,
      listingOmits: _listingOmits,
      busy: _busy,
      language: _language,
      ...older
    } = entry;
    store.set('norde-chat:v1', JSON.stringify([older]));

    expect(loadTranscript()).toEqual([
      { ...entry, language: 'es', cards: [], listingUrl: null, listingOmits: [], busy: false },
    ]);
  });

  it('reads cards saved before the expenses existed', () => {
    const [card] = entry.cards;
    if (!card) throw new Error('The entry has no card');
    const { expenses: _expenses, monthlyTotal: _monthlyTotal, ...olderCard } = card;
    store.set('norde-chat:v1', JSON.stringify([{ ...entry, cards: [olderCard] }]));

    expect(loadTranscript()[0]?.cards[0]).toEqual({
      ...card,
      expenses: null,
      monthlyTotal: null,
    });
  });

  it('starts empty when the stored value is not valid', () => {
    store.set('norde-chat:v1', '{nope');
    expect(loadTranscript()).toEqual([]);
  });
});

describe('draft', () => {
  it('keeps the unsent text in the tab and forgets it when emptied', () => {
    saveDraft('Busco 2 ambientes en Liniers');
    expect(loadDraft()).toBe('Busco 2 ambientes en Liniers');
    expect(store.size).toBe(0);

    saveDraft('');
    expect(loadDraft()).toBe('');
  });
});

describe('last activity', () => {
  it('remembers when the last message was and forgets it on a new chat', () => {
    saveLastActivity(1_700_000_000_000);
    expect(loadLastActivity()).toBe(1_700_000_000_000);

    saveLastActivity(null);
    expect(loadLastActivity()).toBeNull();
  });

  it('ignores an invalid stored value', () => {
    store.set('norde-chat:last-activity', 'ayer');
    expect(loadLastActivity()).toBeNull();
  });
});

describe('isTranscriptInactive', () => {
  const HOUR = 3_600_000;
  const now = 1_700_000_000_000;

  it('is inactive once the idle period of the agent has passed', () => {
    const input = { entries: [entry], now, idleResetMs: 24 * HOUR };

    expect(isTranscriptInactive({ ...input, lastActivityAt: now - 23 * HOUR })).toBe(false);
    expect(isTranscriptInactive({ ...input, lastActivityAt: now - 25 * HOUR })).toBe(true);
  });

  it('takes a saved chat without its last activity as inactive, but never an empty one', () => {
    expect(
      isTranscriptInactive({ entries: [entry], lastActivityAt: null, now, idleResetMs: HOUR }),
    ).toBe(true);
    expect(
      isTranscriptInactive({ entries: [], lastActivityAt: null, now, idleResetMs: HOUR }),
    ).toBe(false);
  });
});
