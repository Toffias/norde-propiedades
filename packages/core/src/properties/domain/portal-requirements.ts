import { PROPERTY_KINDS, type PropertyKind } from './property-catalog';

// Los datos sin los que los portales integrados (MercadoLibre y Zonaprop) rechazan un aviso. El
// panel los marca "(obligatorio)" y avisa antes de guardarlos vacíos (#268); no impide guardar.

/** Un dato de la ficha que algún portal exige. */
export const PORTAL_REQUIRED_FIELDS = [
  'price',
  'location',
  'coordinates',
  'description',
  'surfaceTotalM2',
  'surfaceCoveredM2',
  'rooms',
  'bedrooms',
  'bathrooms',
] as const;
export type PortalRequiredField = (typeof PORTAL_REQUIRED_FIELDS)[number];

/**
 * Lo que piden todos los tipos: precio (MercadoLibre y Zonaprop no publican "a consultar"),
 * ubicación (MercadoLibre), coordenadas y descripción (Zonaprop).
 */
const ALWAYS: readonly PortalRequiredField[] = ['price', 'location', 'coordinates', 'description'];

/**
 * Las medidas y ambientes que MercadoLibre exige por tipo. Las cocheras no: vacías se mandan como 0
 * (decisión de Norde).
 */
const BY_KIND: Readonly<Record<PropertyKind, readonly PortalRequiredField[]>> = {
  apartment: ['surfaceTotalM2', 'surfaceCoveredM2', 'rooms', 'bedrooms', 'bathrooms'],
  ph: ['surfaceTotalM2', 'surfaceCoveredM2', 'rooms', 'bedrooms', 'bathrooms'],
  house: ['surfaceTotalM2', 'surfaceCoveredM2', 'bedrooms', 'bathrooms'],
  land: ['surfaceTotalM2'],
  office: ['surfaceTotalM2', 'surfaceCoveredM2', 'bathrooms'],
  commercial: ['surfaceTotalM2', 'surfaceCoveredM2', 'bathrooms'],
  warehouse: ['surfaceTotalM2', 'surfaceCoveredM2', 'bathrooms'],
  storage: ['surfaceTotalM2', 'surfaceCoveredM2', 'bathrooms'],
  garage: ['surfaceTotalM2'],
};

/** Los datos que los portales exigen para publicar una propiedad de ese tipo. */
export function portalRequiredFields(kind: PropertyKind): readonly PortalRequiredField[] {
  return [...ALWAYS, ...BY_KIND[kind]];
}

/**
 * Los datos exigidos para el tipo guardado en una ficha. Un tipo que no está en el catálogo exige
 * solo lo común a todos.
 */
export function portalRequiredFieldsForType(type: string): readonly PortalRequiredField[] {
  const kind = PROPERTY_KINDS.find((candidate) => candidate === type);
  return kind === undefined ? ALWAYS : portalRequiredFields(kind);
}

/** Los datos exigidos de cada tipo, para un formulario en el que el tipo se puede cambiar. */
export function portalRequiredFieldsByKind(): Readonly<
  Record<PropertyKind, readonly PortalRequiredField[]>
> {
  return {
    apartment: portalRequiredFields('apartment'),
    house: portalRequiredFields('house'),
    ph: portalRequiredFields('ph'),
    land: portalRequiredFields('land'),
    office: portalRequiredFields('office'),
    commercial: portalRequiredFields('commercial'),
    garage: portalRequiredFields('garage'),
    warehouse: portalRequiredFields('warehouse'),
    storage: portalRequiredFields('storage'),
  };
}
