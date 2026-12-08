// Pantalla Búsquedas (Comercial): contactos con búsquedas guardadas que coinciden con unos
// criterios, y el envío de propiedades a varios de ellos.

import { z } from 'zod';

import {
  AmountSchema,
  checkPriceFilters,
  CURRENCIES,
  OPERATIONS,
  PANEL_ROOM_OPTIONS,
  PROPERTY_TYPES,
} from '../../properties/contracts';
import { multiValueSchema, pageQuerySchema } from '../../shared/contracts';

import type { ClientUserRef } from './clients-panel';
import {
  MAX_SEND_MESSAGE_LENGTH,
  MAX_SEND_SUBJECT_LENGTH,
  MAX_SHARED_PROPERTY_COUNT,
} from './shared-listings';

/** Los criterios de una búsqueda guardada, como filtros de la pantalla (y de la URL). */
export const SearchMatchFilterFields = {
  /** Sin operación: cualquiera. */
  operation: z.enum(OPERATIONS).optional(),
  propertyType: multiValueSchema(z.enum(PROPERTY_TYPES)),
  /** Ubicaciones del catálogo; cuentan sus ancestros y lo que tienen adentro. */
  location: multiValueSchema(z.uuid()),
  currency: z.enum(CURRENCIES).optional(),
  minPrice: AmountSchema.optional(),
  maxPrice: AmountSchema.optional(),
  /** Opciones de ambientes; la última es "o más". */
  rooms: multiValueSchema(z.enum(PANEL_ROOM_OPTIONS)),
};

/** La opción de ambientes que significa "o más": no pone tope. */
export const SEARCH_MATCH_OPEN_ROOM_OPTION: (typeof PANEL_ROOM_OPTIONS)[number] = '4';

export const SearchMatchFilterSchema = z
  .object(SearchMatchFilterFields)
  .superRefine(checkPriceFilters);
export type SearchMatchFilter = z.input<typeof SearchMatchFilterSchema>;

export const SEARCH_MATCH_CONTACT_SORT_FIELDS = ['lastSentAt', 'name', 'searchUpdatedAt'] as const;

export const ListSearchMatchContactsQuerySchema = pageQuerySchema({
  sortable: SEARCH_MATCH_CONTACT_SORT_FIELDS,
  defaultSort: { field: 'searchUpdatedAt', direction: 'desc' },
})
  .extend(SearchMatchFilterFields)
  .superRefine(checkPriceFilters);
export type ListSearchMatchContactsQuery = z.input<typeof ListSearchMatchContactsQuerySchema>;

/** La búsqueda guardada del contacto que coincide (la más reciente, si son varias). */
export interface SearchMatchSearchSummary {
  readonly id: string;
  readonly name: string | undefined;
  readonly operation: string;
  readonly propertyTypes: readonly string[];
  readonly currency: string | undefined;
  readonly minPriceCents: bigint | undefined;
  readonly maxPriceCents: bigint | undefined;
  readonly minRooms: number | undefined;
  readonly locationCount: number;
  readonly updatedAt: Date;
}

/** Un contacto con al menos una búsqueda guardada compatible con los filtros. */
export interface SearchMatchContactRow {
  readonly id: string;
  readonly name: string | undefined;
  readonly agent: ClientUserRef | undefined;
  readonly search: SearchMatchSearchSummary;
  /** Cuántas de sus búsquedas coinciden. */
  readonly matchingSearchCount: number;
  readonly hasEmail: boolean;
  readonly hasPhone: boolean;
  /** Es propietario y el actor no puede ver sus datos: no se le escribe desde acá. */
  readonly contactMasked: boolean;
  /** El último envío de propiedades que recibió, por cualquier vía. */
  readonly lastSentAt: Date | undefined;
}

/** Como mucho, los contactos de un envío por email desde la pantalla Búsquedas. */
export const MAX_BULK_EMAIL_CONTACTS = 50;

/**
 * Enviar propiedades por email a varios contactos desde el correo de la computadora: se registra un
 * envío por contacto y vuelve lo que hace falta para abrir el correo (destinatarios en CCO).
 */
export const PrepareBulkEmailInputSchema = z.object({
  clientIds: z
    .array(z.uuid())
    .min(1, 'Elegí al menos un contacto.')
    .max(
      MAX_BULK_EMAIL_CONTACTS,
      `Se puede escribir a hasta ${MAX_BULK_EMAIL_CONTACTS} contactos por vez.`,
    ),
  propertyIds: z
    .array(z.uuid())
    .min(1, 'Elegí al menos una propiedad.')
    .max(
      MAX_SHARED_PROPERTY_COUNT,
      `Se pueden enviar hasta ${MAX_SHARED_PROPERTY_COUNT} propiedades por vez.`,
    ),
  /** Variables de las respuestas rápidas: las del contacto quedan vacías (va a varios). */
  message: z
    .string()
    .trim()
    .max(
      MAX_SEND_MESSAGE_LENGTH,
      `El mensaje puede tener hasta ${MAX_SEND_MESSAGE_LENGTH} caracteres.`,
    )
    .optional(),
  subject: z
    .string()
    .trim()
    .max(
      MAX_SEND_SUBJECT_LENGTH,
      `El asunto puede tener hasta ${MAX_SEND_SUBJECT_LENGTH} caracteres.`,
    )
    .optional(),
});
export type PrepareBulkEmailInput = z.input<typeof PrepareBulkEmailInputSchema>;

export interface PrepareBulkEmailOutput {
  /** Los emails de los contactos, para la copia oculta. */
  readonly bcc: readonly string[];
  readonly subject: string;
  /** El mensaje y, debajo, cada propiedad con su título y el link a su ficha en la web. */
  readonly body: string;
  /** Contactos sin email (o que no se pueden escribir desde acá): no van en el correo. */
  readonly skippedCount: number;
}
