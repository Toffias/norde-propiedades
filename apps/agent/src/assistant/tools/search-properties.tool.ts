import { defineTool } from '@norde/agent-kit';
import {
  amenityCriterion,
  CURRENCIES,
  OPERATIONS,
  PROPERTY_TYPES,
  type SearchPropertiesInput,
} from '@norde/core/properties';
import { htmlToText } from '@norde/core/shared';
import { z } from 'zod';

import { presentCard, presentSummary, toCents } from '../property-presenter';
import type { ContactSearch, CustomerTurnContext } from '../turn-context';

import { UnexpectedToolError, type AssistantToolDeps } from './tool-deps';

// Modo estricto de OpenAI: todos los campos presentes, `null` cuando no aplica.
const Parameters = z.object({
  operation: z.enum(OPERATIONS).nullable().describe('sale = venta, rent = alquiler'),
  propertyType: z.enum(PROPERTY_TYPES).nullable(),
  location: z
    .string()
    .max(100)
    .nullable()
    .describe(
      'Solo el nombre del barrio, localidad, zona o calle, sin aclaraciones ni paréntesis, ej. "Palermo", "Vicente López", "CABA" (para Capital Federal), "Cabildo"',
    ),
  minPrice: z.number().nonnegative().nullable().describe('En la moneda indicada, sin centavos'),
  maxPrice: z.number().nonnegative().nullable(),
  currency: z.enum(CURRENCIES).nullable().describe('Moneda del rango de precio'),
  maxPriceIncludesExpenses: z
    .boolean()
    .nullable()
    .describe(
      'Alquiler en pesos: true si el cliente confirmó que maxPrice incluye las expensas (alquiler + expensas). null si es solo el alquiler o no lo sabés',
    ),
  maxExpenses: z
    .number()
    .nonnegative()
    .nullable()
    .describe('Tope de las expensas solas, en pesos, si el cliente lo pidió. Si no, null'),
  minRooms: z.int().min(0).max(20).nullable().describe('Ambientes mínimos'),
  maxRooms: z.int().min(0).max(20).nullable(),
  minBedrooms: z.int().min(0).max(20).nullable().describe('Dormitorios mínimos'),
  minSurface: z.number().nonnegative().nullable().describe('Superficie total mínima en m²'),
  creditEligible: z
    .boolean()
    .nullable()
    .describe(
      'true si el cliente necesita que sea apta crédito (hipotecario). null si no lo pidió',
    ),
  amenities: z
    .array(z.string().max(40))
    .max(10)
    .nullable()
    .describe(
      'Ej. ["cochera", "pileta", "apto mascotas", "balcón", "apto profesional"]. Apto crédito no va acá',
    ),
  includeReserved: z
    .boolean()
    .nullable()
    .describe(
      'true solo si el cliente nombra una propiedad puntual por la calle (o calle y precio) para identificarla o saber su estado: trae también las reservadas, con status "Reservada". null en una búsqueda de opciones',
    ),
  page: z.int().min(1).max(50).nullable().describe('Página de resultados, empieza en 1'),
});

type Args = z.infer<typeof Parameters>;

const PAGE_SIZE = 3;
const DESCRIPTION_EXCERPT = 800;

const TO_CONFIRM_NOTE =
  'No cumplen los dormitorios pedidos según Características (figura 0 o sin dato), pero cumplen el resto. Leé su descripción: si dice que tiene los dormitorios pedidos, mostrala aparte de las coincidencias, como opción a confirmar, con los dos valores (descripción y Características). Si no lo dice, no la menciones.';
const RESERVED_NOTE =
  'Las de status "Reservada" no se ofrecen ni se cuentan como opciones: informá su estado y el link de su ficha.';

const orUndefined = <T>(value: T | null): T | undefined => value ?? undefined;

export function searchPropertiesTool(deps: AssistantToolDeps) {
  async function run(input: SearchPropertiesInput, includeReserved: boolean) {
    const useCase = includeReserved ? deps.searchListedProperties : deps.searchProperties;
    const result = await useCase.execute(input, deps.actor);
    if (result.isErr() && result.error.type === 'Forbidden') {
      throw new UnexpectedToolError('search_properties', 'forbidden');
    }
    return result;
  }

  /**
   * Sin resultados por los dormitorios: las que cumplen todo lo demás pero tienen 0 dormitorios (o
   * ninguno cargado) en Características y más de un ambiente. Suele ser un dato mal cargado que la
   * descripción contradice: va la descripción para que el modelo decida si es una opción a confirmar.
   */
  async function bedroomCandidates(input: SearchPropertiesInput) {
    const withoutBedrooms = { ...input, minBedrooms: undefined, page: 1, pageSize: PAGE_SIZE };
    const result = await run(withoutBedrooms, false);
    if (result.isErr()) return [];
    const unloaded = result.value.items.filter(
      (p) => (p.bedrooms === null || p.bedrooms === 0) && (p.rooms ?? 0) > 1,
    );
    const candidates = await Promise.all(
      unloaded.map(async (summary) => {
        const detail = await deps.getPropertyDetail.execute({ propertyId: summary.id }, deps.actor);
        if (detail.isErr()) return undefined;
        return {
          ...presentSummary(summary, deps.siteUrl),
          description: htmlToText(detail.value.description).slice(0, DESCRIPTION_EXCERPT),
        };
      }),
    );
    return candidates.filter((c) => c !== undefined);
  }

  return defineTool<CustomerTurnContext, typeof Parameters>({
    name: 'search_properties',
    description:
      'Busca propiedades disponibles de Norde con filtros. Devuelve hasta 3 resultados por página y el total. Usala apenas tengas operación, tipo y zona; el resto de los filtros es opcional.',
    parameters: Parameters,
    execute: async (args, context) => {
      const search: ContactSearch = {
        operation: orUndefined(args.operation),
        propertyType: orUndefined(args.propertyType),
        location: orUndefined(args.location),
        currency: orUndefined(args.currency),
        minPriceCents: args.minPrice === null ? undefined : toCents(args.minPrice),
        maxPriceCents: args.maxPrice === null ? undefined : toCents(args.maxPrice),
        minRooms: orUndefined(args.minRooms),
        maxRooms: orUndefined(args.maxRooms),
        minBedrooms: orUndefined(args.minBedrooms),
        ...(args.creditEligible === true ? { creditEligible: true } : {}),
        amenities: orUndefined(args.amenities),
      };

      const input: SearchPropertiesInput = {
        operation: orUndefined(args.operation),
        propertyType: orUndefined(args.propertyType),
        location: orUndefined(args.location),
        currency: orUndefined(args.currency),
        minPriceCents: search.minPriceCents,
        maxPriceCents: search.maxPriceCents,
        ...(args.maxPriceIncludesExpenses === true ? { maxPriceIncludesExpenses: true } : {}),
        ...(args.maxExpenses === null ? {} : { maxExpensesCents: toCents(args.maxExpenses) }),
        minRooms: orUndefined(args.minRooms),
        maxRooms: orUndefined(args.maxRooms),
        minBedrooms: orUndefined(args.minBedrooms),
        minSurfaceM2: orUndefined(args.minSurface),
        ...(args.creditEligible === true ? { creditEligible: true } : {}),
        amenities: orUndefined(args.amenities),
        page: args.page ?? 1,
        pageSize: PAGE_SIZE,
      };
      const includeReserved = args.includeReserved === true;
      const result = await run(input, includeReserved);
      if (result.isErr()) {
        return {
          error: 'Búsqueda inválida',
          details: result.error.type === 'InvalidSearch' ? result.error.issues : [],
        };
      }

      const page = result.value;
      context.lastSearch = search;
      context.searchResult = { search, total: page.total, catalogOmits: catalogOmits(args) };
      // Las reservadas no llevan tarjeta: no se ofrecen.
      for (const property of page.items.filter((p) => !p.isReserved)) {
        context.shownProperties.set(property.id, presentCard(property, deps.siteUrl));
      }

      const toConfirm =
        page.total === 0 && page.page === 1 && args.minBedrooms !== null && !includeReserved
          ? await bedroomCandidates(input)
          : [];

      return {
        total: page.total,
        page: page.page,
        hasMore: page.page * page.pageSize < page.total,
        // Numeradas de corrido entre páginas: "la 5" no se confunde con la 2 de la primera.
        items: page.items.map((p, i) => ({
          number: (page.page - 1) * page.pageSize + i + 1,
          ...presentSummary(p, deps.siteUrl),
        })),
        ...(page.items.some((p) => p.isReserved) ? { note: RESERVED_NOTE } : {}),
        ...(toConfirm.length > 0 ? { toConfirm, toConfirmNote: TO_CONFIRM_NOTE } : {}),
      };
    },
  });
}

/**
 * Los filtros que el listado de la web no aplica: el link "Ver todas las opciones" puede mostrar
 * propiedades que no cumplen, así que el chat lo avisa. La cochera sí está en el listado.
 */
export function catalogOmits(
  args: Pick<
    Args,
    'maxPriceIncludesExpenses' | 'maxExpenses' | 'creditEligible' | 'minSurface' | 'amenities'
  >,
): string[] {
  const omits = [
    args.maxPriceIncludesExpenses === true ? 'expensas incluidas en el precio máximo' : '',
    args.maxExpenses === null ? '' : 'tope de expensas',
    args.creditEligible === true ? 'apto crédito' : '',
    args.minSurface === null ? '' : 'superficie mínima',
    ...(args.amenities ?? [])
      .filter((amenity) => amenityCriterion(amenity).orField !== 'parkingSpaces')
      .map((amenity) => amenity.trim().toLowerCase()),
  ];
  return omits.filter((omit) => omit !== '');
}
