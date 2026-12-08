import type { RegisterContactInput } from '@norde/core/clients';
import type { ConversationChannel } from '@norde/core/conversations';
import type { OfferAvailability } from '@norde/core/properties/contracts';

import type { RecentProperty } from './recent-properties';

/** Búsqueda del cliente, en el formato en que se guarda en su oportunidad. */
export type ContactSearch = NonNullable<RegisterContactInput['opportunity']['search']>;

/**
 * Una propiedad que el agente vio en el turno, con lo que necesita su tarjeta en el chat del
 * sitio. Los textos ya vienen armados (precio con moneda, operación en español).
 */
export interface ShownProperty {
  readonly id: string;
  readonly title: string;
  /** Link absoluto a la ficha: el agente lo escribe en su texto y así se elige la tarjeta. */
  readonly url: string;
  /** Portada por la ruta pública del sitio, o `null` si no tiene fotos. */
  readonly photoUrl: string | null;
  readonly operation: string;
  readonly price: string;
  /** Expensas, si tiene ("$ 80.000"). */
  readonly expenses: string | null;
  /** Alquiler en pesos con expensas: el total por mes ("$ 830.000"). */
  readonly monthlyTotal: string | null;
  readonly location: string;
  readonly rooms: number | null;
  readonly bedrooms: number | null;
  readonly surfaceM2: number | null;
}

/**
 * Estado de un turno del agente. Las tools lo completan y, al final, el canal arma con él
 * **un solo** mensaje de respuesta (las tools nunca envían mensajes).
 */
export interface CustomerTurnContext {
  readonly channel: ConversationChannel;
  /** Identidad en el canal (el número en WhatsApp). */
  readonly channelExternalId: string;
  /** Teléfono en formato internacional, si el canal lo conoce (WhatsApp). */
  readonly phone: string | undefined;
  readonly contactName: string | undefined;
  readonly now: Date;
  /** La conversación ya está vinculada a un cliente de Norde (se registró antes). */
  readonly knownClient: boolean;
  /**
   * La charla arranca sin memoria (es nueva o pasó el período de inactividad) pero hay una
   * búsqueda anterior: el agente puede retomarla.
   */
  readonly resumedSearch: ContactSearch | undefined;
  /**
   * Propiedades que el contacto vio en turnos anteriores, guardadas en la conversación: siguen
   * ahí aunque la memoria del agente se haya recortado o reiniciado.
   */
  readonly recentProperties: readonly RecentProperty[];
  /**
   * Las de `recentProperties` que ya no se pueden ofrecer (se reservaron, vendieron o
   * despublicaron después de mostrarlas). Lo completa el agente al empezar el turno.
   */
  readonly unavailableProperties: Map<string, Exclude<OfferAvailability, 'available'>>;
  /**
   * La memoria se borró en este turno por inactividad: el agente avisa que solo conserva la charla
   * estas horas y pide que le vuelvan a contar qué busca.
   */
  readonly memoryReset: { readonly afterHours: number } | undefined;
  /**
   * La ficha del sitio desde la que escribe el visitante (chat del sitio), como link absoluto: si
   * dice "este depto", es esa.
   */
  readonly viewingPropertyUrl: string | undefined;
  /**
   * El cliente contó su pedido en estos mensajes separados (WhatsApp): el agente le sugiere que
   * la próxima vez lo mande en uno solo, porque cada respuesta tiene un costo (#265).
   */
  readonly splitMessages: number | undefined;
  /** Propiedades que el agente vio o mostró en este turno. */
  readonly shownProperties: Map<string, ShownProperty>;
  /** Última búsqueda, para guardarla en la conversación y en la oportunidad. */
  lastSearch: ContactSearch | undefined;
  /**
   * La búsqueda hecha en **este** turno y cuántas propiedades encontró (el chat del sitio la
   * linkea). `catalogOmits`: los filtros que el listado de la web no puede aplicar.
   */
  searchResult:
    | {
        readonly search: ContactSearch;
        readonly total: number;
        readonly catalogOmits: readonly string[];
      }
    | undefined;
  /** Foto pedida: se envía como imagen con el texto final de epígrafe. */
  photo: { readonly url: string; readonly propertyId: string } | undefined;
  /** Idioma de la respuesta, para los textos fijos del canal (tarjetas y botones del sitio). */
  language: 'es' | 'en';
  /** Opciones cerradas para responder con botones. */
  buttons: readonly { readonly id: string; readonly title: string }[] | undefined;
  /**
   * Lo registrado en este turno. Sin cliente cuando los datos del chat del sitio apuntaban a un
   * cliente de otra charla: quedó una consulta para revisar y la conversación no se vincula (#221).
   */
  registration:
    | { readonly clientId: string | undefined; readonly opportunityId: string | undefined }
    | undefined;
  /** Hay un registro en curso: el modelo puede llamar a la tool dos veces en paralelo. */
  registering: boolean;
}

export function createTurnContext(input: {
  readonly channel: ConversationChannel;
  readonly channelExternalId: string;
  readonly phone?: string | undefined;
  readonly contactName?: string | undefined;
  readonly previousSearch?: ContactSearch | undefined;
  readonly recentProperties?: readonly RecentProperty[];
  readonly now: Date;
  readonly knownClient?: boolean;
  /** Si la memoria del agente está vacía en este turno. */
  readonly freshMemory?: boolean;
  /** Horas de inactividad tras las que se borró la memoria, si se borró en este turno. */
  readonly memoryResetAfterHours?: number | undefined;
  readonly viewingPropertyUrl?: string | undefined;
  /** Mensajes separados en los que llegó el pedido, si corresponde sugerir mandarlos juntos. */
  readonly splitMessages?: number | undefined;
}): CustomerTurnContext {
  const memoryReset =
    input.memoryResetAfterHours === undefined
      ? undefined
      : { afterHours: input.memoryResetAfterHours };
  return {
    channel: input.channel,
    channelExternalId: input.channelExternalId,
    phone: input.phone,
    contactName: input.contactName,
    now: input.now,
    knownClient: input.knownClient ?? false,
    // Tras el reinicio por inactividad se pide la búsqueda de nuevo: no se retoma la anterior.
    resumedSearch: input.freshMemory && !memoryReset ? input.previousSearch : undefined,
    recentProperties: memoryReset ? [] : (input.recentProperties ?? []),
    unavailableProperties: new Map(),
    memoryReset,
    viewingPropertyUrl: input.viewingPropertyUrl,
    splitMessages: input.splitMessages,
    shownProperties: new Map(),
    lastSearch: input.previousSearch,
    searchResult: undefined,
    photo: undefined,
    language: 'es',
    buttons: undefined,
    registration: undefined,
    registering: false,
  };
}
