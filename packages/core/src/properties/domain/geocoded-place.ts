// Cómo se traduce lo que informa el geocodificador (Nominatim, ADR 0019) a los niveles del
// catálogo de ubicaciones de Norde: CABA con sus barrios; la provincia de Buenos Aires con sus
// partidos y, debajo, sus localidades (Ramos Mejía → La Matanza).

/** Las partes de una dirección que informa el geocodificador, ya sin el formato del proveedor. */
export interface GeocodedPlace {
  /** Barrio o zona dentro de la ciudad ("Palermo"). */
  readonly neighborhood?: string | undefined;
  /** Ciudad, pueblo o localidad ("Buenos Aires", "Ramos Mejía"). */
  readonly locality?: string | undefined;
  /** Partido o departamento ("Partido de La Matanza"). */
  readonly district?: string | undefined;
  /** Provincia ("Ciudad Autónoma de Buenos Aires", "Buenos Aires"). */
  readonly province?: string | undefined;
  readonly country?: string | undefined;
}

/** Los niveles del catálogo, de la provincia al barrio; vacío lo que no se sabe. */
export interface CatalogPlaceNames {
  readonly province: string;
  readonly city: string;
  readonly neighborhood: string;
}

/** La provincia y la localidad con que el catálogo nombra a la Ciudad de Buenos Aires. */
export const CABA = 'CABA';

function clean(value: string | undefined): string {
  return (value ?? '').trim().replace(/\s+/g, ' ');
}

function plain(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

function isCaba(province: string): boolean {
  const name = plain(province);
  return (
    name === 'caba' ||
    name.includes('autonoma de buenos aires') ||
    name.includes('capital federal') ||
    name === 'ciudad de buenos aires'
  );
}

/** "Partido de La Matanza" → "La Matanza"; "Partido del Pilar" → "Pilar"; "Departamento Rosario" → "Rosario". */
function withoutDistrictPrefix(district: string): string {
  return district.replace(/^(partido|departamento|municipio)\s+(del?\s+)?/i, '');
}

/**
 * Los nombres del catálogo para un lugar geocodificado. En CABA la localidad es "CABA" y el barrio
 * el que informa el proveedor. En el resto, la localidad del catálogo es el partido (si lo hay) y
 * la localidad del proveedor queda como barrio; sin partido, la localidad es la del proveedor.
 */
export function catalogPlaceNames(place: GeocodedPlace): CatalogPlaceNames {
  const province = clean(place.province);
  const locality = clean(place.locality);
  const neighborhood = clean(place.neighborhood);
  const district = withoutDistrictPrefix(clean(place.district));

  if (isCaba(province) || (province === '' && isCaba(locality))) {
    const barrio = neighborhood !== '' ? neighborhood : isCaba(locality) ? '' : locality;
    return {
      province: CABA,
      city: CABA,
      neighborhood: plain(barrio) === 'buenos aires' ? '' : barrio,
    };
  }
  if (district !== '' && plain(district) !== plain(locality)) {
    return { province, city: district, neighborhood: locality !== '' ? locality : neighborhood };
  }
  const city = locality !== '' ? locality : district;
  return { province, city, neighborhood: plain(neighborhood) === plain(city) ? '' : neighborhood };
}
