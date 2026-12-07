import type { PropertyCover } from '@norde/core/properties/contracts';

export type CoverOwner = 'property' | 'development';

const OWNER_PATHS: Readonly<Record<CoverOwner, string>> = {
  property: '/propiedades',
  development: '/emprendimientos',
};

/**
 * La miniatura de la portada: la URL firmada que trae el listado o, si no la trae (disco local, otras
 * pantallas), la ruta del panel (el storage es privado).
 */
export function propertyCoverUrl(
  propertyId: string,
  cover: PropertyCover,
  owner: CoverOwner = 'property',
): string {
  if (cover.url !== undefined) return cover.url;
  const ready = cover.hasThumbnail ? 'ready' : 'pending';
  const variant = cover.reserved === true ? 'reserved' : 'thumbnail';
  return `${OWNER_PATHS[owner]}/${propertyId}/fotos/${cover.mediaId}?v=${variant}&r=${ready}`;
}
