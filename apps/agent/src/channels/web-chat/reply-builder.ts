import type { OutboundMessage } from '@norde/core/conversations';
import { amenityCriterion } from '@norde/core/properties';

import type { CustomerTurnContext, ShownProperty } from '../../assistant/turn-context';

export const FALLBACK_TEXT =
  'Perdón, tuve un problema para procesar tu mensaje. ¿Me lo repetís en un momento?';

export const UNSUPPORTED_TEXT =
  'Por ahora solo puedo leer mensajes de texto. ¿Me contás por escrito qué estás buscando?';

const TEXT_LIMIT = 4096;
const SHORT_BODY_LIMIT = 1024;
/** Tarjetas por respuesta: el agente muestra hasta 3 propiedades, con margen por si suma otra. */
const MAX_CARDS = 6;

/** La tarjeta de una propiedad en el chat: foto, nombre, datos básicos y link a la ficha. */
export type WebChatPropertyCard = ShownProperty;

/**
 * La búsqueda que hizo el agente en el turno, para el link "Ver todas las opciones en la web".
 * Los precios van en unidades (sin centavos); la web arma la URL del listado con sus filtros.
 */
export interface WebChatListingSearch {
  readonly operation: string | null;
  readonly propertyType: string | null;
  readonly location: string | null;
  readonly currency: string | null;
  readonly minPrice: number | null;
  readonly maxPrice: number | null;
  readonly minRooms: number | null;
  readonly maxRooms: number | null;
  readonly minBedrooms: number | null;
  /** Con al menos una cochera (el listado tiene ese filtro). */
  readonly withParking: boolean;
  /** Filtros de la búsqueda que el listado no aplica: el link avisa que puede mostrar de más. */
  readonly catalogOmits: readonly string[];
  /** Cuántas propiedades encontró la búsqueda. */
  readonly total: number;
}

/** Lo que dibuja el widget del sitio: el texto (markdown liviano), una foto, tarjetas y botones. */
export interface WebChatReplyView {
  readonly text: string;
  /** Idioma de los textos fijos del widget (tarjetas, "Ver todas las opciones"). */
  readonly language: 'es' | 'en';
  readonly photoUrl: string | null;
  readonly cards: readonly WebChatPropertyCard[];
  /** Solo si el agente buscó en este turno y encontró algo. */
  readonly listing: WebChatListingSearch | null;
  readonly buttons: readonly { readonly id: string; readonly title: string }[];
}

/** La respuesta para el widget y el mensaje equivalente del core, que queda registrado. */
export interface WebChatReply {
  readonly view: WebChatReplyView;
  readonly stored: OutboundMessage;
}

/**
 * Arma la respuesta del chat del sitio con el texto final del agente y lo que pidieron las
 * tools. En la web no hay costo por mensaje: el texto, la foto y los botones van juntos.
 */
export function buildWebChatReply(
  finalText: string | undefined,
  context: Pick<
    CustomerTurnContext,
    'photo' | 'buttons' | 'shownProperties' | 'searchResult' | 'language'
  >,
): WebChatReply {
  const text = (finalText ?? '').trim().slice(0, TEXT_LIMIT) || FALLBACK_TEXT;
  const buttons = context.buttons ?? [];
  const cards = mentionedProperties(text, [...context.shownProperties.values()]).map((card) =>
    localizedCard(card, context.language),
  );
  // Si las tarjetas ya muestran todo lo encontrado (una propiedad buscada por su calle), el link
  // al listado no suma nada.
  const listing =
    cards.length >= (context.searchResult?.total ?? 0) ? null : listingSearch(context.searchResult);
  const view = {
    text,
    language: context.language,
    photoUrl: context.photo?.url ?? null,
    cards,
    listing,
    buttons,
  };

  if (buttons.length > 0 && text.length <= SHORT_BODY_LIMIT) {
    return {
      view,
      stored: {
        type: 'buttons',
        text,
        buttons: [...buttons],
        ...(context.photo ? { imageUrl: context.photo.url } : {}),
      },
    };
  }
  if (context.photo && text.length <= SHORT_BODY_LIMIT) {
    return { view, stored: { type: 'image', imageUrl: context.photo.url, caption: text } };
  }
  return { view, stored: { type: 'text', text } };
}

/** Respuesta de texto fijo (aviso o error), sin foto ni botones. */
export function plainReply(text: string): WebChatReply {
  return {
    view: { text, language: 'es', photoUrl: null, cards: [], listing: null, buttons: [] },
    stored: { type: 'text', text },
  };
}

const ENGLISH_LABELS: Readonly<Record<string, string>> = {
  Venta: 'Sale',
  Alquiler: 'Rent',
  'Alquiler temporario': 'Temporary rent',
  'Consultar precio': 'Price on request',
};

/** La operación y "Consultar precio" en el idioma de la respuesta. El título va como se publicó. */
function localizedCard(card: WebChatPropertyCard, language: 'es' | 'en'): WebChatPropertyCard {
  if (language === 'es') return card;
  return {
    ...card,
    operation: ENGLISH_LABELS[card.operation] ?? card.operation,
    price: ENGLISH_LABELS[card.price] ?? card.price,
  };
}

/**
 * Las propiedades que el agente nombró con el link de su ficha, en el orden del texto. Las que
 * vio pero no mencionó (otros resultados de la búsqueda) no llevan tarjeta.
 */
export function mentionedProperties(
  text: string,
  shown: readonly ShownProperty[],
): WebChatPropertyCard[] {
  return shown
    .map((property) => ({ property, at: mentionIndex(text, property.url) }))
    .filter((entry) => entry.at >= 0)
    .sort((a, b) => a.at - b.at)
    .slice(0, MAX_CARDS)
    .map((entry) => entry.property);
}

/** Dónde aparece la ficha en el texto (con o sin dominio), o -1. */
function mentionIndex(text: string, url: string): number {
  const path = new URL(url).pathname;
  const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // `-p-01` no tiene que coincidir con `-p-010`.
  return text.search(new RegExp(`${escaped}(?![\\w-])`));
}

const toUnits = (cents: bigint | undefined): number | null =>
  cents === undefined ? null : Number(cents / 100n);

function listingSearch(result: CustomerTurnContext['searchResult']): WebChatListingSearch | null {
  if (!result || result.total === 0) return null;
  const { search } = result;
  return {
    operation: search.operation ?? null,
    propertyType: search.propertyType ?? null,
    location: search.location ?? null,
    currency: search.currency ?? null,
    minPrice: toUnits(search.minPriceCents),
    maxPrice: toUnits(search.maxPriceCents),
    minRooms: search.minRooms ?? null,
    maxRooms: search.maxRooms ?? null,
    minBedrooms: search.minBedrooms ?? null,
    withParking: (search.amenities ?? []).some(
      (amenity) => amenityCriterion(amenity).orField === 'parkingSpaces',
    ),
    catalogOmits: result.catalogOmits,
    total: result.total,
  };
}
