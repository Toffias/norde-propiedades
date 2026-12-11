import type { ListingSource } from '@norde/core/portals';

import type { MlAttribute } from './mercadolibre-listing';

// Servicios, ambientes y adicionales de la ficha → atributos de sí o no del aviso de MercadoLibre,
// más los datos sueltos que ML pide aparte (bauleras, piso, tipo de seguridad, medidas del lote).
// Lo que acepta cada categoría sale de la API pública (`/categories/{id}/attributes`), relevada el
// 2026-12-10: los que no son `hidden` ni `read_only`, más los que manda Tokko en sus avisos (que sí
// se cierran solos), aunque sean `hidden`. Un atributo que la categoría no tiene no se manda.

/**
 * El valor de un atributo de sí o no (`value_type: boolean`). La guía de inmuebles pide el texto
 * "junto con el ID preestablecido": `242085` es "Sí" y `242084` es "No" en todas las categorías.
 */
export function yesNoValue(value: boolean): Omit<MlAttribute, 'id'> {
  return value
    ? { value_id: '242085', value_name: 'Sí' }
    : { value_id: '242084', value_name: 'No' };
}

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
  // En Argentina el SUM es el salón de fiestas del edificio.
  'amenity-sum': ['HAS_MULTIPURPOSE_ROOM', 'HAS_PARTY_ROOM'],
  'amenity-salon-de-fiestas': ['HAS_PARTY_ROOM'],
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
  'amenity-barrio-privado': ['IN_GATED_COMMUNITY', 'WITH_GATED_COMMUNITY'],
  'amenity-portones-electricos': ['HAS_ELECTRIC_GATE_OPENER'],
  'amenity-puerta-de-garaje-automatica': ['HAS_ELECTRIC_GATE_OPENER'],
  'amenity-armarios-empotrados': ['HAS_CLOSETS'],
  'amenity-accesibilidad-para-movilidad-reducida': ['WHEELCHAIR_RAMP'],
  'amenity-apto-mascotas': ['IS_SUITABLE_FOR_PETS'],
  // Ítems que el catálogo inicial no trae: los toma si Norde los suma con ese nombre.
  'room-suite': ['HAS_BEDROOM_SUITE'],
  'room-dormitorio-en-suite': ['HAS_BEDROOM_SUITE'],
  'room-playroom': ['HAS_PLAYROOM'],
  'room-sala-de-juegos': ['HAS_PLAYROOM'],
  'room-desayunador': ['HAS_BREAKFAST_BAR'],
  'service-cisterna': ['HAS_CISTERN'],
  'service-grupo-electrogeno': ['HAS_ELECTRIC_GENERATOR'],
  'service-energia-solar': ['WITH_SOLAR_ENERGY'],
  'amenity-jacuzzi': ['HAS_JACUZZI'],
  'amenity-hidromasaje': ['HAS_JACUZZI'],
  'amenity-cisterna': ['HAS_CISTERN'],
  'amenity-grupo-electrogeno': ['HAS_ELECTRIC_GENERATOR'],
  'amenity-paneles-solares': ['WITH_SOLAR_ENERGY'],
  'amenity-playroom': ['HAS_PLAYROOM'],
  'amenity-desayunador': ['HAS_BREAKFAST_BAR'],
  'amenity-recepcion': ['HAS_FRONT_DESK'],
  'amenity-business-center': ['HAS_BUSINESS_CENTER'],
  'amenity-microcine': ['HAS_CINEMA_HALL'],
  'amenity-sala-de-cine': ['HAS_CINEMA_HALL'],
  'amenity-roof-garden': ['HAS_ROOF_GARDEN'],
  'amenity-espacios-verdes': ['WITH_GREEN_AREA'],
  'amenity-cancha-de-paddle': ['HAS_PADDLE_COURT'],
  'amenity-cancha-de-padel': ['HAS_PADDLE_COURT'],
  'amenity-cancha-de-futbol': ['WITH_SOCCER_FIELD'],
  'amenity-cancha-de-basquet': ['HAS_BASKETBALL_COURT'],
  'amenity-cancha-de-usos-multiples': ['HAS_MULTIPLE_USE_COURT'],
};

/**
 * Los de sí o no que manda Tokko y no salen de ningún ítem del catálogo: siempre "No". La calidad
 * (`HAS_GOOD_QUALITY`) y el remate (`IS_PROPERTY_IN_AUCTION`) son `hidden` en todas las categorías.
 */
const ALWAYS_NO = ['HAS_GOOD_QUALITY', 'IS_PROPERTY_IN_AUCTION'];

/** Los atributos de sí o no que se pueden marcar: los que no son "Sí" van como "No", como Tokko. */
const FLAGS = [...new Set([...Object.values(FEATURE_ATTRIBUTES).flat(), ...ALWAYS_NO])];

/**
 * Los atributos que Tokko manda con valor aunque no tenga el dato y que no son de sí o no:
 * `CONDO_VALUE`, `IPTU_TAX` y `SOCIAL_STRATUM` son de otros países (`hidden` en MLA) y van en 0.
 */
const FOREIGN = ['CONDO_VALUE', 'IPTU_TAX', 'SOCIAL_STRATUM'];

/** Lo que manda Tokko en departamentos (venta y alquiler), además de lo de arriba. */
const APARTMENT_TOKKO = [
  ...FOREIGN,
  'APARTMENTS_PER_FLOOR',
  'APARTMENT_NUMBER',
  'APARTMENT_PROPERTY_SUBTYPE',
  'BALCONY_AREA',
  'FLOORS',
  'TOWER_NUMBER',
  'HAS_BASKETBALL_COURT',
  'HAS_BEDROOM_SUITE',
  'HAS_BREAKFAST_BAR',
  'HAS_BUSINESS_CENTER',
  'HAS_CINEMA_HALL',
  'HAS_CISTERN',
  'HAS_ELECTRIC_GENERATOR',
  'HAS_FRONT_DESK',
  'HAS_GOOD_QUALITY',
  'HAS_JACUZZI',
  'HAS_MULTIPLE_USE_COURT',
  'HAS_PADDLE_COURT',
  'HAS_PARTY_ROOM',
  'HAS_PLAYROOM',
  'HAS_ROOF_GARDEN',
  'WITH_GREEN_AREA',
  'WITH_SOCCER_FIELD',
  'WITH_SOLAR_ENERGY',
];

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

/** Lo de Tokko que admiten las dos categorías de casas. */
const HOUSE_TOKKO = [
  'IPTU_TAX',
  'SOCIAL_STRATUM',
  'BALCONY_AREA',
  'FLOORS',
  'HAS_BEDROOM_SUITE',
  'HAS_CINEMA_HALL',
  'HAS_CISTERN',
  'HAS_GOOD_QUALITY',
  'HAS_JACUZZI',
  'HAS_PLAYROOM',
  'WITH_GREEN_AREA',
  'WITH_SOCCER_FIELD',
  'WITH_SOLAR_ENERGY',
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
// Lo de Tokko por categoría: `IS_PROPERTY_IN_AUCTION` solo existe en las de venta, y la casa en
// venta no tiene `CONDO_VALUE`; el resto es igual entre venta y alquiler.
const AUCTION = 'IS_PROPERTY_IN_AUCTION';
// `WITH_GATED_COMMUNITY` no figura en la definición de ninguna categoría, pero MercadoLibre lo guardó
// en el aviso de departamento en venta que publicó Tokko: se manda solo ahí.
const GATED = 'WITH_GATED_COMMUNITY';
const CATEGORY_ATTRIBUTES: Readonly<Record<string, ReadonlySet<string>>> = {
  MLA401686: new Set([...APARTMENT, ...APARTMENT_TOKKO, AUCTION, GATED]),
  MLA1473: new Set([...APARTMENT, 'HAS_CABLE_TV', ...APARTMENT_TOKKO]),
  MLA401685: new Set([
    ...HOUSE_SALE,
    ...HOUSE_TOKKO,
    'HAS_BASKETBALL_COURT',
    'HAS_BREAKFAST_BAR',
    'HAS_ELECTRIC_GENERATOR',
    'HAS_PADDLE_COURT',
    'HAS_PARTY_ROOM',
    AUCTION,
  ]),
  MLA1467: new Set([...HOUSE_RENT, ...HOUSE_TOKKO, 'CONDO_VALUE']),
  MLA105182: new Set([...PH, 'HAS_GOOD_QUALITY', 'HAS_JACUZZI', 'HAS_PLAYROOM']),
  MLA105181: new Set([...PH, 'HAS_GOOD_QUALITY', 'HAS_JACUZZI', 'HAS_PLAYROOM']),
  MLA401687: new Set([...LAND, ...FOREIGN, 'HAS_GOOD_QUALITY', AUCTION]),
  MLA1494: new Set([...LAND, ...FOREIGN, 'HAS_GOOD_QUALITY']),
  MLA401684: new Set([
    ...OFFICE,
    ...FOREIGN,
    'HAS_ELECTRIC_GENERATOR',
    'HAS_FRONT_DESK',
    'HAS_GOOD_QUALITY',
    AUCTION,
  ]),
  MLA50539: new Set([
    ...OFFICE,
    ...FOREIGN,
    'HAS_ELECTRIC_GENERATOR',
    'HAS_FRONT_DESK',
    'HAS_GOOD_QUALITY',
  ]),
  MLA79244: new Set([
    ...COMMERCIAL,
    ...FOREIGN,
    'FLOORS',
    'HAS_ELECTRIC_GENERATOR',
    'HAS_GOOD_QUALITY',
    AUCTION,
  ]),
  MLA79243: new Set([
    ...COMMERCIAL,
    ...FOREIGN,
    'FLOORS',
    'HAS_ELECTRIC_GENERATOR',
    'HAS_GOOD_QUALITY',
  ]),
  MLA50543: new Set([...GARAGE, 'HAS_GOOD_QUALITY']),
  MLA50542: new Set([...GARAGE, 'HAS_GOOD_QUALITY']),
  MLA1477: new Set([
    ...WAREHOUSE,
    ...FOREIGN,
    'HAS_ELECTRIC_GENERATOR',
    'HAS_GOOD_QUALITY',
    AUCTION,
  ]),
  MLA1476: new Set([...WAREHOUSE, ...FOREIGN, 'HAS_ELECTRIC_GENERATOR', 'HAS_GOOD_QUALITY']),
};

/** Las categorías de departamentos: ahí `FLOORS` son los pisos del edificio, que no cargamos. */
const APARTMENT_CATEGORIES: ReadonlySet<string> = new Set(['MLA401686', 'MLA1473']);

/** Valores de `APARTMENT_PROPERTY_SUBTYPE`: "Departamento" y "Monoambiente". */
const SUBTYPE_APARTMENT = '266319';
const SUBTYPE_STUDIO = '266321';

/** Valor de `SECURITY_TYPE` "24 horas"; la casa en venta tiene otro ID ("24 hs"). */
const SECURITY_24_HOURS = '13836687';
const SECURITY_24_HOURS_BY_CATEGORY: Readonly<Record<string, string>> = { MLA401685: '14263186' };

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
  source: Pick<ListingSource, 'featureKeys' | 'characteristics' | 'floor' | 'unit'>,
): MlAttribute[] {
  const accepted = CATEGORY_ATTRIBUTES[categoryId];
  if (accepted === undefined) return [];
  const keys = new Set(source.featureKeys);
  const marked = new Set(source.featureKeys.flatMap((key) => FEATURE_ATTRIBUTES[key] ?? []));
  const c = source.characteristics;
  if ((c.toilets ?? 0) > 0) marked.add('HAS_HALF_BATH');

  const attributes: MlAttribute[] = FLAGS.filter((id) => accepted.has(id)).map((id) => ({
    id,
    ...yesNoValue(marked.has(id)),
  }));
  const add = (id: string, attribute: Omit<MlAttribute, 'id'> | undefined) => {
    if (attribute !== undefined && accepted.has(id)) attributes.push({ id, ...attribute });
  };
  add('WAREHOUSES', { value_name: keys.has('room-baulera') ? '1' : '0' });
  if (keys.has('amenity-seguridad-24-h')) {
    add('SECURITY_TYPE', {
      value_id: SECURITY_24_HOURS_BY_CATEGORY[categoryId] ?? SECURITY_24_HOURS,
    });
  }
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
  // Lo que Tokko manda en 0 cuando no tiene el dato. No cargamos superficie de balcón, pisos del
  // edificio, departamentos por piso ni torre; "Una planta" es una casa o un local de un piso.
  for (const id of [...FOREIGN, 'APARTMENTS_PER_FLOOR', 'TOWER_NUMBER']) {
    add(id, { value_name: '0' });
  }
  add('BALCONY_AREA', { value_name: '0 m²' });
  const onePlant = keys.has('amenity-una-planta') && !APARTMENT_CATEGORIES.has(categoryId);
  add('FLOORS', { value_name: onePlant ? '1' : '0' });
  // "Monoambiente" es un departamento de un ambiente; el resto, "Departamento".
  add('APARTMENT_PROPERTY_SUBTYPE', {
    value_id: c.rooms === 1 ? SUBTYPE_STUDIO : SUBTYPE_APARTMENT,
  });
  // ML no muestra el número de departamento en el aviso. Sin unidad no se manda: es texto libre.
  const unit = source.unit?.trim();
  add('APARTMENT_NUMBER', unit === undefined || unit === '' ? undefined : { value_name: unit });
  return attributes;
}
