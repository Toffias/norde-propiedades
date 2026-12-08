import type { ListingImage } from '../properties/view';
import type { NeighborhoodShowcaseItem } from './queries';

// Las portadas de "Elegí tu barrio" que Norde elige en Payload, por nombre de barrio. Se combinan
// con los barrios que salen de los emprendimientos publicados.

/** Para comparar el nombre de Payload con el del catálogo: sin tildes, mayúsculas ni espacios de más. */
export function neighborhoodKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Cada barrio con la portada de Payload si la tiene; si no, la del emprendimiento. */
export function withNeighborhoodCovers(
  neighborhoods: readonly NeighborhoodShowcaseItem[],
  covers: ReadonlyMap<string, ListingImage>,
): NeighborhoodShowcaseItem[] {
  return neighborhoods.map((neighborhood) => ({
    ...neighborhood,
    cover: covers.get(neighborhoodKey(neighborhood.name)) ?? neighborhood.cover,
  }));
}
