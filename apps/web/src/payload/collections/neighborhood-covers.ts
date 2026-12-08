import type { CollectionConfig } from 'payload';

import { anyone, authenticated } from '../access';
import { revalidateOnChange, revalidateOnDelete } from '../hooks/revalidate-blog';

/**
 * Fotos de portada de los barrios en "Elegí tu barrio" (`/emprendimientos`). Los barrios salen
 * solos de los emprendimientos publicados; acá solo se elige la foto. Un barrio sin portada usa
 * la foto del emprendimiento más reciente.
 */
export const NeighborhoodCovers: CollectionConfig<'neighborhood-covers'> = {
  slug: 'neighborhood-covers',
  labels: { singular: 'Portada de barrio', plural: 'Portadas de barrios' },
  access: { read: anyone, create: authenticated, update: authenticated, delete: authenticated },
  admin: {
    group: 'Emprendimientos',
    useAsTitle: 'name',
    defaultColumns: ['name', 'cover'],
    description:
      'La foto de cada barrio en "Elegí tu barrio". Sin portada, se usa la foto del emprendimiento más reciente del barrio.',
  },
  defaultSort: 'name',
  fields: [
    {
      name: 'name',
      label: 'Barrio',
      type: 'text',
      required: true,
      unique: true,
      admin: {
        description:
          'Escrito como en el panel de gestión (ej.: "Villa Luro", "Ramos Mejía"). No importan las tildes ni las mayúsculas.',
      },
    },
    {
      name: 'cover',
      label: 'Foto de portada',
      type: 'upload',
      relationTo: 'media',
      required: true,
      admin: { description: 'Vertical o cuadrada, de al menos 1200 px de alto.' },
    },
  ],
  hooks: { afterChange: [revalidateOnChange], afterDelete: [revalidateOnDelete] },
};
