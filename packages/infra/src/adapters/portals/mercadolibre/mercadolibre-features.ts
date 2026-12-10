import type { ListingSource } from '@norde/core/portals';

import type { MlAttribute } from './mercadolibre-listing';

// Servicios, ambientes y adicionales de la ficha → atributos de sí o no del aviso de MercadoLibre,
// más los datos sueltos que ML pide aparte (bauleras, piso, tipo de seguridad, medidas del lote).
// Lo que acepta cada categoría sale de la API pública (`/categories/{id}/attributes`), relevada el
// 2026-12-10: solo los atributos que no son `hidden` ni `read_only`. Un atributo que la categoría no
// tiene no se manda.

/** Clave estable del catálogo (`feature.key`) → los atributos de ML que marca como "Sí". */
const FEATURE_ATTRIBUTES: Readonly<Record<string, readonly string[]>> = {
  // Servicios
  'service-agua-corriente': ['HAS_TAP_WATER'],
  'service-agua-potable': ['HAS_TAP_WATER'],
  'service-cloacas': ['HAS_DRAINAGE'],
  'service-gas-natural': ['HAS_NATURAL_GAS'],
  'service-electricidad': ['HAS_ELECTRIC_LIGHT'],
  'service-internet': ['HAS_INTERNET_ACCESS'],
  'service-cable': ['HAS_CABLE_TV'],
  'service-telefono': ['HAS_TELEPHONE_LINE'],
  'service-calefaccion-central': ['HAS_HEATING'],
  'service-losa-radiante': ['HAS_HEATING'],
  // Ambientes
  'room-cocina': ['HAS_KITCHEN'],
  'room-comedor': ['HAS_DINNING_ROOM'],
  'room-living': ['HAS_LIVING_ROOM'],
  'room-living-comedor': ['HAS_LIVING_ROOM', 'HAS_DINNING_ROOM'],
  'room-lavadero': ['HAS_LAUNDRY'],
  'room-balcon': ['HAS_BALCONY'],
  'room-terraza': ['HAS_TERRACE'],
  'room-patio': ['HAS_PATIO'],
  'room-jardin': ['HAS_GARDEN'],
  'room-dependencia-de-servicio': ['HAS_MAID_ROOM'],
  'room-escritorio': ['HAS_STUDY'],
  'room-vestidor': ['HAS_DRESSING_ROOM'],
  'room-toilette': ['HAS_HALF_BATH'],
  'room-quincho': ['HAS_GRILL'],
  'room-altillo': ['HAS_ATTIC'],
  // Adicionales
  'amenity-pileta': ['HAS_SWIMMING_POOL'],
  'amenity-pileta-cubierta': ['HAS_SWIMMING_POOL'],
  'amenity-pileta-descubierta': ['HAS_SWIMMING_POOL'],
  'amenity-parrilla': ['HAS_GRILL'],
  'amenity-parrilla-techada': ['HAS_GRILL'],
  'amenity-zona-de-parrillas': ['HAS_GRILL'],
  'amenity-sum': ['HAS_MULTIPURPOSE_ROOM'],
  'amenity-gimnasio': ['HAS_GYM'],
  'amenity-laundry': ['HAS_COMMON_LAUNDRY'],
  'amenity-seguridad-24-h': ['HAS_SECURITY'],
  'amenity-ascensor': ['HAS_LIFT'],
  'amenity-cochera-de-cortesia': ['HAS_GUEST_PARKING'],
  'amenity-sauna': ['HAS_SAUNA'],
  'amenity-cancha-de-tenis': ['HAS_TENNIS_COURT'],
  'amenity-juegos-infantiles': ['HAS_PLAYGROUND'],
  'amenity-aire-acondicionado': ['HAS_AIR_CONDITIONING'],
  'amenity-calefaccion': ['HAS_HEATING'],
  'amenity-calefaccion-por-gas': ['HAS_HEATING'],
  'amenity-calefaccion-por-aire': ['HAS_HEATING'],
  'amenity-calefaccion-frio-calor': ['HAS_HEATING', 'HAS_AIR_CONDITIONING'],
  'amenity-caldera': ['HAS_BOILER'],
  'amenity-caldera-central': ['HAS_BOILER'],
  'amenity-alarma': ['HAS_ALARM'],
  'amenity-chimenea': ['HAS_INDOOR_FIREPLACE'],
  'amenity-lavarropas': ['WITH_LAUNDRY_CONNECTION'],
  'amenity-heladera': ['HAS_FRIDGE'],
  'amenity-barrio-privado': ['IN_GATED_COMMUNITY'],
  'amenity-portones-electricos': ['HAS_ELECTRIC_GATE_OPENER'],
  'amenity-puerta-de-garaje-automatica': ['HAS_ELECTRIC_GATE_OPENER'],
  'amenity-armarios-empotrados': ['HAS_CLOSETS'],
  'amenity-accesibilidad-para-movilidad-reducida': ['WHEELCHAIR_RAMP'],
  'amenity-apto-mascotas': ['IS_SUITABLE_FOR_PETS'],
};

/** Los atributos de sí o no que se pueden marcar: los que no son "Sí" van como "No", como Tokko. */
const FLAGS = [...new Set(Object.values(FEATURE_ATTRIBUTES).flat())];

const APARTMENT = [
  'HAS_TAP_WATER',
  'HAS_NATURAL_GAS',
  'HAS_INTERNET_ACCESS',
  'HAS_TELEPHONE_LINE',
  'HAS_HEATING',
  'HAS_KITCHEN',
  'HAS_DINNING_ROOM',
  'HAS_LIVING_ROOM',
  'HAS_LAUNDRY',
  'HAS_BALCONY',
  'HAS_TERRACE',
  'HAS_PATIO',
  'HAS_GARDEN',
  'HAS_MAID_ROOM',
  'HAS_STUDY',
  'HAS_DRESSING_ROOM',
  'HAS_HALF_BATH',
  'HAS_GRILL',
  'WAREHOUSES',
  'HAS_SWIMMING_POOL',
  'HAS_MULTIPURPOSE_ROOM',
  'HAS_GYM',
  'HAS_COMMON_LAUNDRY',
  'HAS_SECURITY',
  'SECURITY_TYPE',
  'HAS_LIFT',
  'HAS_GUEST_PARKING',
  'HAS_SAUNA',
  'HAS_TENNIS_COURT',
  'HAS_PLAYGROUND',
  'HAS_AIR_CONDITIONING',
  'HAS_BOILER',
  'HAS_INDOOR_FIREPLACE',
  'WITH_LAUNDRY_CONNECTION',
  'HAS_FRIDGE',
  'IN_GATED_COMMUNITY',
  'HAS_CLOSETS',
  'WHEELCHAIR_RAMP',
  'IS_SUITABLE_FOR_PETS',
  'UNIT_FLOOR',
];

const HOUSE_SALE = [
  'HAS_TAP_WATER',
  'HAS_NATURAL_GAS',
  'HAS_INTERNET_ACCESS',
  'HAS_TELEPHONE_LINE',
  'HAS_HEATING',
  'HAS_KITCHEN',
  'HAS_DINNING_ROOM',
  'HAS_LIVING_ROOM',
  'HAS_LAUNDRY',
  'HAS_BALCONY',
  'HAS_TERRACE',
  'HAS_PATIO',
  'HAS_GARDEN',
  'HAS_MAID_ROOM',
  'HAS_STUDY',
  'HAS_DRESSING_ROOM',
  'HAS_HALF_BATH',
  'HAS_GRILL',
  'HAS_ATTIC',
  'WAREHOUSES',
  'HAS_SWIMMING_POOL',
  'HAS_GYM',
  'HAS_SECURITY',
  'SECURITY_TYPE',
  'HAS_LIFT',
  'HAS_GUEST_PARKING',
  'HAS_SAUNA',
  'HAS_TENNIS_COURT',
  'HAS_PLAYGROUND',
  'HAS_AIR_CONDITIONING',
  'HAS_BOILER',
  'HAS_ALARM',
  'HAS_INDOOR_FIREPLACE',
  'WITH_LAUNDRY_CONNECTION',
  'HAS_FRIDGE',
  'IN_GATED_COMMUNITY',
  'HAS_ELECTRIC_GATE_OPENER',
  'HAS_CLOSETS',
];

const HOUSE_RENT = [
  ...HOUSE_SALE.filter((id) => id !== 'HAS_TENNIS_COURT' && id !== 'HAS_PLAYGROUND'),
  'HAS_CABLE_TV',
  'IS_SUITABLE_FOR_PETS',
  'LAND_AREA',
];

const PH = [
  'HAS_NATURAL_GAS',
  'HAS_INTERNET_ACCESS',
  'HAS_TELEPHONE_LINE',
  'HAS_HEATING',
  'HAS_KITCHEN',
  'HAS_DINNING_ROOM',
  'HAS_LIVING_ROOM',
  'HAS_BALCONY',
  'HAS_TERRACE',
  'HAS_PATIO',
  'HAS_GARDEN',
  'HAS_MAID_ROOM',
  'HAS_STUDY',
  'HAS_DRESSING_ROOM',
  'HAS_HALF_BATH',
  'HAS_GRILL',
  'WAREHOUSES',
  'HAS_SWIMMING_POOL',
  'HAS_MULTIPURPOSE_ROOM',
  'HAS_GYM',
  'HAS_SECURITY',
  'HAS_AIR_CONDITIONING',
  'HAS_INDOOR_FIREPLACE',
  'HAS_CLOSETS',
  'UNIT_FLOOR',
];

const LAND = [
  'HAS_TAP_WATER',
  'HAS_DRAINAGE',
  'HAS_NATURAL_GAS',
  'HAS_ELECTRIC_LIGHT',
  'HAS_SECURITY',
  'LOT_WIDTH',
  'LOT_DEPTH',
];

const OFFICE = [
  'HAS_TAP_WATER',
  'HAS_NATURAL_GAS',
  'HAS_ELECTRIC_LIGHT',
  'HAS_INTERNET_ACCESS',
  'HAS_TELEPHONE_LINE',
  'HAS_HEATING',
  'HAS_KITCHEN',
  'HAS_DINNING_ROOM',
  'HAS_TERRACE',
  'WAREHOUSES',
  'HAS_GYM',
  'HAS_SECURITY',
  'HAS_LIFT',
  'HAS_GUEST_PARKING',
  'HAS_AIR_CONDITIONING',
  'UNIT_FLOOR',
];

const COMMERCIAL = [
  'HAS_TAP_WATER',
  'HAS_NATURAL_GAS',
  'HAS_ELECTRIC_LIGHT',
  'HAS_INTERNET_ACCESS',
  'HAS_TELEPHONE_LINE',
  'HAS_HEATING',
  'HAS_KITCHEN',
  'WAREHOUSES',
  'HAS_SECURITY',
  'HAS_GUEST_PARKING',
  'HAS_AIR_CONDITIONING',
  'WHEELCHAIR_RAMP',
];

const GARAGE = ['HAS_SECURITY'];

const WAREHOUSE = [
  'HAS_TAP_WATER',
  'HAS_NATURAL_GAS',
  'HAS_ELECTRIC_LIGHT',
  'HAS_INTERNET_ACCESS',
  'HAS_TELEPHONE_LINE',
  'HAS_HEATING',
  'HAS_SECURITY',
  'HAS_AIR_CONDITIONING',
  'HAS_ALARM',
];

/** Categoría → los atributos de este archivo que acepta. Una categoría que no está: ninguno. */
const CATEGORY_ATTRIBUTES: Readonly<Record<string, ReadonlySet<string>>> = {
  MLA401686: new Set(APARTMENT),
  MLA1473: new Set([...APARTMENT, 'HAS_CABLE_TV']),
  MLA401685: new Set(HOUSE_SALE),
  MLA1467: new Set(HOUSE_RENT),
  MLA105182: new Set(PH),
  MLA105181: new Set(PH),
  MLA401687: new Set(LAND),
  MLA1494: new Set(LAND),
  MLA401684: new Set(OFFICE),
  MLA50539: new Set(OFFICE),
  MLA79244: new Set(COMMERCIAL),
  MLA79243: new Set(COMMERCIAL),
  MLA50543: new Set(GARAGE),
  MLA50542: new Set(GARAGE),
  MLA1477: new Set(WAREHOUSE),
  MLA1476: new Set(WAREHOUSE),
};

/** Valor de `SECURITY_TYPE` "24 horas". */
const SECURITY_24_HOURS = '13836687';

/** "4" → 4; "PB" o "planta baja" → 0. Otro texto ("Entrepiso") no se manda. */
function floorNumber(floor: string | undefined): number | undefined {
  const text = floor?.trim().toLowerCase();
  if (text === undefined || text === '') return undefined;
  if (text === 'pb' || text === 'planta baja') return 0;
  return /^\d{1,3}$/.test(text) ? Number(text) : undefined;
}

function meters(value: number): string {
  return `${Number(value.toFixed(2))} m`;
}

/**
 * Los atributos que salen del catálogo de la ficha y de los datos sueltos, filtrados por lo que
 * acepta la categoría. Los de sí o no se mandan todos: "Sí" si la propiedad tiene el ítem marcado
 * (o, el toilette, si tiene toilettes cargados) y "No" si no.
 */
export function featureAttributes(
  categoryId: string,
  source: Pick<ListingSource, 'featureKeys' | 'characteristics' | 'floor'>,
): MlAttribute[] {
  const accepted = CATEGORY_ATTRIBUTES[categoryId];
  if (accepted === undefined) return [];
  const keys = new Set(source.featureKeys);
  const marked = new Set(source.featureKeys.flatMap((key) => FEATURE_ATTRIBUTES[key] ?? []));
  const c = source.characteristics;
  if ((c.toilets ?? 0) > 0) marked.add('HAS_HALF_BATH');

  const attributes: MlAttribute[] = FLAGS.filter((id) => accepted.has(id)).map((id) => ({
    id,
    value_name: marked.has(id) ? 'Sí' : 'No',
  }));
  const add = (id: string, attribute: Omit<MlAttribute, 'id'> | undefined) => {
    if (attribute !== undefined && accepted.has(id)) attributes.push({ id, ...attribute });
  };
  add('WAREHOUSES', { value_name: keys.has('room-baulera') ? '1' : '0' });
  if (keys.has('amenity-seguridad-24-h')) add('SECURITY_TYPE', { value_id: SECURITY_24_HOURS });
  const floor = floorNumber(source.floor);
  add('UNIT_FLOOR', floor === undefined ? undefined : { value_name: String(floor) });
  add('LOT_WIDTH', c.frontM === undefined ? undefined : { value_name: meters(c.frontM) });
  add('LOT_DEPTH', c.depthM === undefined ? undefined : { value_name: meters(c.depthM) });
  add(
    'LAND_AREA',
    c.surfaceLandM2 === undefined
      ? undefined
      : { value_name: `${Number(c.surfaceLandM2.toFixed(2))} m²` },
  );
  return attributes;
}
