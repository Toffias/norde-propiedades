import type { Condition, Disposition, Orientation } from './property-details';

// Cómo se traducen los atributos de una propiedad de la API de Tokko: sus `tags` (servicios,
// ambientes y adicionales), la orientación, la disposición, el estado y si es apto crédito. Tokko
// manda textos en español; lo que no se reconoce no se adivina.

/** Sin acentos, mayúsculas ni espacios de más. */
function key(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Los atributos de sí o no de la ficha que en Tokko son un tag. */
export type TokkoFlag =
  | 'professionalUse'
  | 'isFurnished'
  | 'immediateDeed'
  | 'creditEligible'
  | 'acceptsSwap'
  | 'hasFinancing';

/** Un tag de Tokko traducido: un ítem del catálogo de Norde (por su `key`) o un atributo de sí o no. */
export type TokkoTagMatch =
  | { readonly kind: 'feature'; readonly featureKey: string }
  | { readonly kind: 'flag'; readonly flag: TokkoFlag };

const feature = (featureKey: string): TokkoTagMatch => ({ kind: 'feature', featureKey });
const flag = (name: TokkoFlag): TokkoTagMatch => ({ kind: 'flag', flag: name });

/**
 * El nombre del tag en Tokko (normalizado) → lo que es en Norde. Se busca por nombre y no por el
 * ID de Tokko: los tags propios de cada inmobiliaria tienen IDs distintos. Las claves de Norde son
 * las del catálogo inicial (migración 0009) y las que sumó el feedback de #268 (migración 0073).
 */
const TAGS: Readonly<Record<string, TokkoTagMatch>> = {
  // Servicios
  'agua corriente': feature('service-agua-corriente'),
  'agua potable': feature('service-agua-potable'),
  'energia trifasica': feature('service-energia-trifasica'),
  trifasica: feature('service-energia-trifasica'),
  'losa radiante': feature('service-losa-radiante'),
  'calefaccion por losa radiante': feature('service-losa-radiante'),
  cloaca: feature('service-cloacas'),
  cloacas: feature('service-cloacas'),
  'gas natural': feature('service-gas-natural'),
  electricidad: feature('service-electricidad'),
  pavimento: feature('service-pavimento'),
  internet: feature('service-internet'),
  wifi: feature('service-internet'),
  cable: feature('service-cable'),
  'tv por cable': feature('service-cable'),
  telefono: feature('service-telefono'),
  'linea telefonica': feature('service-telefono'),
  'calefaccion central': feature('service-calefaccion-central'),
  'agua caliente central': feature('service-agua-caliente-central'),
  'termotanque central': feature('service-agua-caliente-central'),
  // Ambientes
  cocina: feature('room-cocina'),
  comedor: feature('room-comedor'),
  living: feature('room-living'),
  'living comedor': feature('room-living-comedor'),
  lavadero: feature('room-lavadero'),
  balcon: feature('room-balcon'),
  'balcon terraza': feature('room-balcon'),
  terraza: feature('room-terraza'),
  patio: feature('room-patio'),
  jardin: feature('room-jardin'),
  baulera: feature('room-baulera'),
  dependencia: feature('room-dependencia-de-servicio'),
  'dependencia de servicio': feature('room-dependencia-de-servicio'),
  escritorio: feature('room-escritorio'),
  vestidor: feature('room-vestidor'),
  toilette: feature('room-toilette'),
  quincho: feature('room-quincho'),
  sotano: feature('room-sotano'),
  altillo: feature('room-altillo'),
  // Adicionales
  pileta: feature('amenity-pileta'),
  piscina: feature('amenity-pileta'),
  'pileta descubierta': feature('amenity-pileta-descubierta'),
  'pileta cubierta': feature('amenity-pileta-cubierta'),
  'pileta comunitaria': feature('amenity-pileta'),
  parrilla: feature('amenity-parrilla'),
  sum: feature('amenity-sum'),
  'salon de usos multiples': feature('amenity-sum'),
  gimnasio: feature('amenity-gimnasio'),
  solarium: feature('amenity-solarium'),
  laundry: feature('amenity-laundry'),
  lavanderia: feature('amenity-laundry'),
  seguridad: feature('amenity-seguridad-24-h'),
  'seguridad 24 hs': feature('amenity-seguridad-24-h'),
  'seguridad 24 h': feature('amenity-seguridad-24-h'),
  vigilancia: feature('amenity-seguridad-24-h'),
  ascensor: feature('amenity-ascensor'),
  'cochera de cortesia': feature('amenity-cochera-de-cortesia'),
  sauna: feature('amenity-sauna'),
  'cancha de tenis': feature('amenity-cancha-de-tenis'),
  'juegos infantiles': feature('amenity-juegos-infantiles'),
  'aire acondicionado': feature('amenity-aire-acondicionado'),
  'aire acondicionado individual': feature('amenity-aire-acondicionado'),
  'aire acondicionado central': feature('amenity-aire-acondicionado'),
  calefaccion: feature('amenity-calefaccion'),
  'calefaccion por gas': feature('amenity-calefaccion-por-gas'),
  'calefaccion por aire': feature('amenity-calefaccion-por-aire'),
  'calefaccion frio/calor': feature('amenity-calefaccion-frio-calor'),
  'frio/calor': feature('amenity-calefaccion-frio-calor'),
  caldera: feature('amenity-caldera'),
  'caldera central': feature('amenity-caldera-central'),
  alarma: feature('amenity-alarma'),
  chimenea: feature('amenity-chimenea'),
  hogar: feature('amenity-chimenea'),
  lavarropas: feature('amenity-lavarropas'),
  lavavajillas: feature('amenity-lavavajillas'),
  secarropas: feature('amenity-secarropas'),
  heladera: feature('amenity-heladera'),
  'termotanque individual': feature('amenity-termotanque-individual'),
  'riego automatico': feature('amenity-riego-automatico'),
  'barrio privado': feature('amenity-barrio-privado'),
  'barrio cerrado': feature('amenity-barrio-privado'),
  'parrilla techada': feature('amenity-parrilla-techada'),
  'zona de parrillas': feature('amenity-zona-de-parrillas'),
  'portones electricos': feature('amenity-portones-electricos'),
  luminoso: feature('amenity-luminoso'),
  'una planta': feature('amenity-una-planta'),
  'al rio': feature('amenity-al-rio'),
  'armarios empotrados': feature('amenity-armarios-empotrados'),
  'apto discapacitados': feature('amenity-accesibilidad-para-movilidad-reducida'),
  'cochera fija': feature('amenity-cochera-fija'),
  'apto mascotas': feature('amenity-apto-mascotas'),
  'permite mascotas': feature('amenity-apto-mascotas'),
  // Atributos de sí o no de la ficha
  'apto profesional': flag('professionalUse'),
  amoblado: flag('isFurnished'),
  amueblado: flag('isFurnished'),
  'escritura inmediata': flag('immediateDeed'),
  'apto credito': flag('creditEligible'),
  permuta: flag('acceptsSwap'),
  'acepta permuta': flag('acceptsSwap'),
  financiacion: flag('hasFinancing'),
  'acepta financiacion': flag('hasFinancing'),
};

/** Qué es en Norde un tag de Tokko; `undefined` si no tiene equivalente. */
export function tokkoTag(name: string): TokkoTagMatch | undefined {
  return TAGS[key(name)];
}

const ORIENTATIONS: Readonly<Record<string, Orientation>> = {
  norte: 'north',
  sur: 'south',
  este: 'east',
  oeste: 'west',
  noreste: 'northeast',
  noroeste: 'northwest',
  sudeste: 'southeast',
  sureste: 'southeast',
  sudoeste: 'southwest',
  suroeste: 'southwest',
};

export function tokkoOrientation(raw: string | undefined): Orientation | undefined {
  return raw === undefined ? undefined : ORIENTATIONS[key(raw)];
}

const DISPOSITIONS: Readonly<Record<string, Disposition>> = {
  frente: 'front',
  contrafrente: 'back',
  interno: 'internal',
  lateral: 'lateral',
};

export function tokkoDisposition(raw: string | undefined): Disposition | undefined {
  return raw === undefined ? undefined : DISPOSITIONS[key(raw)];
}

const CONDITIONS: Readonly<Record<string, Condition>> = {
  'a estrenar': 'brand_new',
  excelente: 'excellent',
  'muy bueno': 'very_good',
  bueno: 'good',
  regular: 'fair',
  'a reciclar': 'to_renovate',
  'a refaccionar': 'to_renovate',
};

/** El estado de la propiedad; "---" y lo que no se reconoce es sin dato. */
export function tokkoCondition(raw: string | undefined): Condition | undefined {
  return raw === undefined ? undefined : CONDITIONS[key(raw)];
}

/** `credit_eligible` de Tokko: solo "Apto crédito" es sí ("No elegible", "No especificado": no). */
export function tokkoCreditEligible(raw: string | undefined): boolean {
  return raw !== undefined && key(raw) === 'apto credito';
}
