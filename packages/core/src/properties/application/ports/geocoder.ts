import type { Result } from '../../../shared';
import type { GeocodedPlace } from '../../domain/geocoded-place';

/** Dirección a ubicar en el mapa. La calle y la altura son privadas: no salen del sistema más que acá. */
export interface GeocodingRequest {
  readonly street: string;
  readonly streetNumber: string | undefined;
  readonly neighborhood: string;
  readonly city: string;
  readonly province: string;
}

export interface GeocodingFailedError {
  readonly type: 'GeocodingFailed';
}

/** Lo que encontró el proveedor: las coordenadas y, si las informa, las partes de la dirección. */
export interface GeocodedAddress {
  readonly latitude: number;
  readonly longitude: number;
  readonly place?: GeocodedPlace | undefined;
}

/** Convierte una dirección en coordenadas (Nominatim de OpenStreetMap, ADR 0019). */
export interface Geocoder {
  /** `undefined`: el proveedor respondió, pero no encontró la dirección. */
  locate(
    request: GeocodingRequest,
  ): Promise<Result<GeocodedAddress | undefined, GeocodingFailedError>>;
}
