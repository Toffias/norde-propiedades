import {
  LISTING_OPERATIONS,
  type ListingOperation,
  type ListingPropertyKind,
  type ListingSource,
  type ListingType,
  type PropertyListingContent,
} from '@norde/core/portals';
import { Phone } from '@norde/core/shared';

import { featureAttributes, yesNoValue } from './mercadolibre-features';

// Traducción pura de una publicación al aviso de MercadoLibre (categoría, atributos, contacto). Los
// IDs salen de la API pública de categorías de MLA (`/categories/{id}/attributes`), relevados el
// 2026-10-06. Sin llamadas a la API: lo que necesita red (ubicación, token) está en el conector.

/** Hoja de la categoría por tipo y operación ("Propiedades individuales", nunca emprendimientos). */
const CATEGORIES: Readonly<Record<ListingPropertyKind, Partial<Record<ListingOperation, string>>>> =
  {
    apartment: { sale: 'MLA401686', rent: 'MLA1473', temporary_rent: 'MLA50279' },
    house: { sale: 'MLA401685', rent: 'MLA1467', temporary_rent: 'MLA50278' },
    ph: { sale: 'MLA105182', rent: 'MLA105181', temporary_rent: 'MLA105180' },
    land: { sale: 'MLA401687', rent: 'MLA1494' },
    office: { sale: 'MLA401684', rent: 'MLA50539' },
    commercial: { sale: 'MLA79244', rent: 'MLA79243' },
    garage: { sale: 'MLA50543', rent: 'MLA50542' },
    warehouse: { sale: 'MLA1477', rent: 'MLA1476' },
    // ML no separa depósitos de galpones: van a la misma categoría.
    storage: { sale: 'MLA1477', rent: 'MLA1476' },
  };

/**
 * Los planes de un aviso de MercadoLibre: su tipo de aviso (`listing_type_id`). Plata es el paquete
 * de publicaciones; Oro y Oro Premium destacan el aviso (ADR 0062).
 */
export const ML_PLANS = ['silver', 'gold', 'gold_premium'] as const;

/**
 * El tipo de un aviso sin plan, que se pidió antes de que ML eligiera plan (simple o destacado).
 * Un destacado sin plan es uno vinculado de Tokko o publicado como `gold_premium` (D-33).
 */
export const ML_LISTING_TYPES: Readonly<Record<ListingType, string>> = {
  simple: 'silver',
  featured: 'gold_premium',
};

/** El `listing_type_id` que se pide: el plan, o el del tipo si el aviso todavía no tiene plan. */
export function listingTypeIdOf(content: {
  readonly listingType: ListingType;
  readonly plan: string | undefined;
}): string {
  return content.plan ?? ML_LISTING_TYPES[content.listingType];
}

/** Si el aviso de ML ya tiene el tipo pedido. Sin plan, alcanza con que sea simple o destacado. */
export function hasListingType(
  listingTypeId: string | null | undefined,
  content: { readonly listingType: ListingType; readonly plan: string | undefined },
): boolean {
  return content.plan === undefined
    ? listingTypeOf(listingTypeId) === content.listingType
    : listingTypeId === content.plan;
}

/**
 * Simple o destacado según el tipo de aviso de ML: `silver` es simple y cualquier `gold*` (los que
 * usaba Tokko: `gold`, `gold_special`) es destacado. Otro tipo no se reconoce.
 */
export function listingTypeOf(listingTypeId: string | null | undefined): ListingType | undefined {
  if (listingTypeId === 'silver') return 'simple';
  if (listingTypeId?.startsWith('gold') === true) return 'featured';
  return undefined;
}

/** Fotos por aviso de inmuebles. */
export const ML_MAX_PICTURES = 30;
export const ML_MAX_TITLE = 200;

type NumericField =
  'surfaceTotal' | 'surfaceCovered' | 'rooms' | 'bedrooms' | 'bathrooms' | 'parkingSpaces';

/** Lo que MercadoLibre exige por tipo. Las cocheras vacías se mandan como 0 (decisión de Norde). */
export const REQUIRED: Readonly<Record<ListingPropertyKind, readonly NumericField[]>> = {
  apartment: ['surfaceTotal', 'surfaceCovered', 'rooms', 'bedrooms', 'bathrooms', 'parkingSpaces'],
  ph: ['surfaceTotal', 'surfaceCovered', 'rooms', 'bedrooms', 'bathrooms', 'parkingSpaces'],
  house: ['surfaceTotal', 'surfaceCovered', 'bedrooms', 'bathrooms', 'parkingSpaces'],
  land: ['surfaceTotal'],
  office: ['surfaceTotal', 'surfaceCovered', 'bathrooms', 'parkingSpaces'],
  commercial: ['surfaceTotal', 'surfaceCovered', 'bathrooms', 'parkingSpaces'],
  warehouse: ['surfaceTotal', 'surfaceCovered', 'bathrooms', 'parkingSpaces'],
  storage: ['surfaceTotal', 'surfaceCovered', 'bathrooms', 'parkingSpaces'],
  garage: ['surfaceTotal'],
};

/** Cómo se nombra cada campo en "Falta…" / "Faltan…" (`plural` elige el verbo). */
const FIELD_LABELS: Readonly<Record<NumericField, { text: string; plural: boolean }>> = {
  surfaceTotal: { text: 'la superficie total', plural: false },
  surfaceCovered: { text: 'la superficie cubierta', plural: false },
  rooms: { text: 'los ambientes', plural: true },
  bedrooms: { text: 'los dormitorios', plural: true },
  bathrooms: { text: 'los baños', plural: true },
  parkingSpaces: { text: 'las cocheras', plural: true },
};

function numericValue(source: ListingSource, field: NumericField): number | undefined {
  const c = source.characteristics;
  switch (field) {
    case 'surfaceTotal':
      return c.surfaceTotalM2 ?? (source.kind === 'land' ? c.surfaceLandM2 : undefined);
    case 'surfaceCovered':
      return c.surfaceCoveredM2;
    case 'rooms':
      return c.rooms;
    case 'bedrooms':
      return c.bedrooms;
    case 'bathrooms':
      return c.bathrooms;
    case 'parkingSpaces':
      return c.parkingSpaces ?? 0;
  }
}

/**
 * La operación de una categoría de "Propiedades individuales" (la inversa de `categoryOf`), para
 * los avisos que publicó otro sistema. Una categoría que no está en la tabla no se sabe.
 */
export function operationOfCategory(categoryId: string): ListingOperation | undefined {
  for (const operations of Object.values(CATEGORIES)) {
    for (const [operation, category] of Object.entries(operations)) {
      if (category === categoryId) return LISTING_OPERATIONS.find((o) => o === operation);
    }
  }
  return undefined;
}

export function categoryOf(kind: ListingPropertyKind, operation: ListingOperation | undefined) {
  // ML publica un aviso por operación: sin operación no hay categoría.
  return operation === undefined ? undefined : CATEGORIES[kind][operation];
}

/**
 * Lo que le falta a la publicación para MercadoLibre, en español para la ficha. Vacío: se puede
 * mandar.
 */
export function listingProblems(content: PropertyListingContent): string[] {
  const { source, operation } = content;
  const problems: string[] = [];
  if (operation === 'temporary_rent') {
    problems.push(
      'El alquiler temporario todavía no se publica en MercadoLibre: pide huéspedes, horarios y estadía mínima, que no cargamos.',
    );
  } else if (categoryOf(source.kind, operation) === undefined) {
    problems.push('MercadoLibre no tiene categoría para este tipo de propiedad en esta operación.');
  }
  for (const field of REQUIRED[source.kind]) {
    if (numericValue(source, field) === undefined) {
      const label = FIELD_LABELS[field];
      problems.push(`${label.plural ? 'Faltan' : 'Falta'} ${label.text}.`);
    }
  }
  if (source.photos.length === 0) {
    problems.push('MercadoLibre exige al menos una foto lista y marcada "Mostrar en la web".');
  }
  if (!source.contact.fromBranch) {
    problems.push(
      'La propiedad no tiene sucursal, y MercadoLibre exige el WhatsApp de la sucursal en cada aviso. La propiedad toma la sucursal de su captador: volvé a elegirlo en "Cambiar captador".',
    );
  } else {
    problems.push(...whatsappProblems(source.contact));
  }
  if (source.location.city === undefined && source.location.neighborhood === undefined) {
    problems.push('Falta la ubicación (localidad o barrio).');
  }
  return problems;
}

/**
 * Lo que le falta al WhatsApp de la sucursal: MercadoLibre lo exige y solo toma números de Argentina
 * (con otro código de país rechaza el aviso sin explicar por qué).
 */
export function whatsappProblems(contact: ListingSource['contact']): string[] {
  if (contact.whatsapp === undefined) {
    return [
      `La sucursal ${contact.name} no tiene WhatsApp: cargalo en Mi empresa → Sucursales. MercadoLibre lo exige en cada aviso.`,
    ];
  }
  if (!contact.whatsapp.replace(/\D/g, '').startsWith('54')) {
    return [
      `El WhatsApp de la sucursal ${contact.name} no es de Argentina (+54): MercadoLibre solo toma números argentinos. Cambialo en Mi empresa → Sucursales.`,
    ];
  }
  const parts = splitPhone(contact.whatsapp);
  if (parts === undefined) {
    return [
      `El WhatsApp de la sucursal ${contact.name} no es un número válido de Argentina. Revisalo en Mi empresa → Sucursales.`,
    ];
  }
  if (!parts.mobile) {
    return [
      `El WhatsApp de la sucursal ${contact.name} es un número fijo o le falta el 9 de celular (+54 9 …): MercadoLibre lo toma como celular de WhatsApp. Corregilo en Mi empresa → Sucursales.`,
    ];
  }
  return [];
}

export interface MlAttribute {
  readonly id: string;
  readonly value_name?: string;
  readonly value_id?: string;
}

const FACING: Readonly<Record<string, string>> = {
  north: '242327',
  south: '242328',
  east: '242329',
  west: '242330',
};

const DISPOSITION: Readonly<Record<string, string>> = {
  front: '242077',
  back: '242076',
  internal: '242078',
  lateral: '242079',
};

/** Valor de `LAND_ACCESS` "Otro": todavía no cargamos el acceso de los terrenos. */
const LAND_ACCESS_OTHER = '245047';

const RESIDENTIAL: readonly ListingPropertyKind[] = ['apartment', 'house', 'ph'];

function quantity(value: number): string {
  return String(Math.round(value));
}

function area(value: number): string {
  return `${Number(value.toFixed(2))} m²`;
}

/** Los atributos del aviso: los obligatorios de la categoría y los opcionales que tenemos. */
export function listingAttributes(content: PropertyListingContent): MlAttribute[] {
  const { source, operation } = content;
  const c = source.characteristics;
  const attributes: MlAttribute[] = [];
  const add = (id: string, value: string | undefined) => {
    if (value !== undefined) attributes.push({ id, value_name: value });
  };
  const required = REQUIRED[source.kind];
  const has = (field: NumericField) => required.includes(field);

  const total = numericValue(source, 'surfaceTotal');
  add('TOTAL_AREA', total === undefined ? undefined : area(total));
  if (has('surfaceCovered') || c.surfaceCoveredM2 !== undefined) {
    add('COVERED_AREA', c.surfaceCoveredM2 === undefined ? undefined : area(c.surfaceCoveredM2));
  }
  if (source.kind !== 'land' && source.kind !== 'garage') {
    if (RESIDENTIAL.includes(source.kind)) {
      add('ROOMS', c.rooms === undefined ? undefined : quantity(c.rooms));
      add('BEDROOMS', c.bedrooms === undefined ? undefined : quantity(c.bedrooms));
    }
    add('FULL_BATHROOMS', c.bathrooms === undefined ? undefined : quantity(c.bathrooms));
    add('PARKING_LOTS', quantity(c.parkingSpaces ?? 0));
  }
  if (source.kind === 'land') attributes.push({ id: 'LAND_ACCESS', value_id: LAND_ACCESS_OTHER });

  add('PROPERTY_AGE', c.ageYears === undefined ? undefined : `${quantity(c.ageYears)} años`);
  // La guía de MercadoLibre da las expensas por obligatorias en las viviendas: sin dato van en 0,
  // como las manda Tokko.
  if (source.expensesCents !== undefined) {
    add('MAINTENANCE_FEE', `${quantity(Number(source.expensesCents) / 100)} ARS`);
  } else if (RESIDENTIAL.includes(source.kind)) {
    add('MAINTENANCE_FEE', '0 ARS');
  }
  const facing = c.orientation === undefined ? undefined : FACING[c.orientation];
  if (facing !== undefined && ['apartment', 'house', 'ph', 'office'].includes(source.kind)) {
    attributes.push({ id: 'FACING', value_id: facing });
  }
  const disposition = c.disposition === undefined ? undefined : DISPOSITION[c.disposition];
  if (disposition !== undefined && ['apartment', 'ph', 'office'].includes(source.kind)) {
    attributes.push({ id: 'DISPOSITION', value_id: disposition });
  }
  if (source.kind === 'apartment' || source.kind === 'house') {
    attributes.push({ id: 'FURNISHED', ...yesNoValue(c.isFurnished) });
    attributes.push({ id: 'PROFESSIONAL_USE_ALLOWED', ...yesNoValue(c.professionalUse) });
  }
  if (operation === 'sale' && RESIDENTIAL.includes(source.kind)) {
    attributes.push({ id: 'SUITABLE_FOR_MORTGAGE_LOAN', ...yesNoValue(source.creditEligible) });
  }
  if (!(source.kind === 'ph' && operation === 'sale')) add('PROPERTY_CODE', source.code);
  // El horario de atención de la sucursal: existe en todas las categorías. Sin dato no se manda.
  add('CONTACT_SCHEDULE', source.contact.schedule?.slice(0, 255));
  const category = categoryOf(source.kind, operation);
  if (category !== undefined) attributes.push(...featureAttributes(category, source));
  return attributes;
}

/**
 * Las partes de un número de Argentina, como las separa Tokko: `+5491166000000` es un celular
 * (`mobile`) del área `11` con número `66000000`, y `+5493515551234` uno del área `351`. Un número
 * inválido o de otro país es `undefined`.
 */
export function splitPhone(e164: string | undefined) {
  return e164 === undefined ? undefined : Phone.argentineParts(e164);
}

/**
 * El WhatsApp como lo pide la guía de MercadoLibre ("Actualiza tus publicaciones"): solo dígitos,
 * el código de país en `country_code2` y el resto del número junto en `phone2`. `+5491166000000` →
 * `54` y `91166000000`. Un número que no es de Argentina no se manda.
 */
export function whatsappContact(e164: string | undefined) {
  if (splitPhone(e164) === undefined) return undefined;
  const digits = (e164 ?? '').replace(/\D/g, '');
  return { country_code2: digits.slice(0, 2), phone2: digits.slice(2) };
}

/**
 * El contacto del aviso. MercadoLibre exige el WhatsApp (`country_code2` y `phone2`, ver
 * `whatsappContact`) y pide el objeto completo, como en su guía: lo que no tenemos va vacío. El
 * teléfono va con país, área y número separados, como lo manda Tokko (`+54` / `11` / número).
 */
export function sellerContact(source: Pick<ListingSource, 'contact'>) {
  const phone = splitPhone(source.contact.phone);
  return {
    contact: source.contact.name.slice(0, 60),
    other_info: '',
    country_code: phone === undefined ? '' : phone.mobile ? '+549' : '+54',
    area_code: phone?.areaCode ?? '',
    phone: phone?.number ?? '',
    ...whatsappContact(source.contact.whatsapp),
    email: source.contact.email ?? '',
    webpage: '',
  };
}

/** El título, recortado al largo de la categoría (si ML no lo informa, el de inmuebles). */
export function listingTitle(source: ListingSource, maxLength = ML_MAX_TITLE): string {
  return source.title.trim().slice(0, maxLength);
}

/** El precio de la operación, en unidades enteras de la moneda. */
export function listingPrice(content: PropertyListingContent) {
  const offered = content.source.operations.find((o) => o.operation === content.operation);
  if (offered?.priceCents === undefined) return undefined;
  return { price: Math.round(Number(offered.priceCents) / 100), currency: offered.currency };
}

/**
 * El link de un aviso por su ID, si MercadoLibre no lo informa: `MLA4267074504` →
 * `https://articulo.mercadolibre.com.ar/MLA-4267074504` (MercadoLibre lo redirige al aviso).
 */
export function itemPermalink(externalId: string): string {
  return `https://articulo.mercadolibre.com.ar/${externalId.replace(/^([A-Z]+)(\d+)$/, '$1-$2')}`;
}

export function listingPictures(source: ListingSource) {
  return source.photos.slice(0, ML_MAX_PICTURES).map((photo) => ({ source: photo.url }));
}

/**
 * La clave interna con que otro sistema (Tokko) cargó el aviso: el atributo `PROPERTY_CODE`, que
 * Tokko (y Norde) llena con el código de la propiedad; si no está, el campo del vendedor o el
 * atributo `SELLER_SKU`. Tal cual viene, recortada; vacía, `undefined`.
 */
export function sellerReference(item: {
  readonly seller_custom_field?: string | null | undefined;
  readonly attributes?:
    | readonly { readonly id: string; readonly value_name?: string | null | undefined }[]
    | null
    | undefined;
}): string | undefined {
  const attribute = (id: string) => item.attributes?.find((a) => a.id === id)?.value_name;
  return [attribute('PROPERTY_CODE'), item.seller_custom_field, attribute('SELLER_SKU')]
    .map((value) => value?.trim())
    .find((value): value is string => value !== undefined && value !== '');
}
