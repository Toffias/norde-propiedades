import { z } from 'zod';

/** Largo máximo de un mensaje del visitante (el mismo recorte que aplica el agente). */
export const CHAT_MAX_CHARS = 1000;

/** Lo que manda el widget por cada mensaje. */
export const ChatMessageInputSchema = z.object({
  /** Lo genera el navegador: un reintento con el mismo ID no se responde dos veces. */
  messageId: z.uuid(),
  text: z.string().trim().min(1).max(CHAT_MAX_CHARS),
  /** La ficha abierta cuando escribió: el agente sabe a cuál se refiere con "este depto". */
  propertySlug: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .max(200)
    .optional(),
});

export type ChatMessageInput = z.infer<typeof ChatMessageInputSchema>;

/** Tarjeta de una propiedad que nombró el agente: los textos ya vienen armados. */
export interface ChatPropertyCard {
  readonly id: string;
  readonly title: string;
  /** Link absoluto a la ficha. */
  readonly url: string;
  readonly photoUrl: string | null;
  /** "Venta", "Alquiler". */
  readonly operation: string;
  /** "USD 165.000", "Consultar precio". */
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

/** Respuesta del agente, tal como la dibuja el widget. */
export interface ChatReply {
  /** Markdown liviano: negrita, listas y links. */
  readonly text: string;
  /** Idioma de los textos fijos que acompañan la respuesta (tarjetas, link al listado). */
  readonly language: 'es' | 'en';
  readonly photoUrl: string | null;
  readonly cards: readonly ChatPropertyCard[];
  /** "Ver todas las opciones en la web": el listado con la búsqueda del agente, si buscó. */
  readonly listingUrl: string | null;
  /** Filtros de la búsqueda que el listado no aplica: se avisan junto al link. */
  readonly listingOmits: readonly string[];
  readonly buttons: readonly { readonly id: string; readonly title: string }[];
}

export type ChatActionResult =
  /** `reply: null` cuando el agente no tiene nada que decir (por ejemplo, a un "gracias"). */
  | { readonly status: 'ok'; readonly reply: ChatReply | null }
  | {
      readonly status: 'error';
      readonly message: string;
      /** Un límite de mensajes: el widget ofrece seguir por WhatsApp o la página de contacto. */
      readonly busy?: true;
    };
