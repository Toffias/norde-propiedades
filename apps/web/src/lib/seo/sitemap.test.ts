import { describe, expect, it } from 'vitest';

import { buildSitemap } from './sitemap';

const SITE = 'https://norde.com.ar';

describe('buildSitemap', () => {
  it('lists the home, the properties, the developments, the fixed pages, the blog, the posts and the privacy policy', () => {
    const sitemap = buildSitemap(SITE, {
      posts: [
        { slug: 'aumento-ipc', updatedAt: '2026-09-10T00:00:00.000Z' },
        { slug: 'vivir-en-palermo', updatedAt: '2026-09-20T00:00:00.000Z' },
      ],
      categories: [{ slug: 'alquilar', updatedAt: '2026-09-01T00:00:00.000Z' }],
      properties: ['ph-4-ambientes-liniers-dep0002'],
      developments: ['torre-gurruchaga-emp0001'],
    });

    expect(sitemap.map((e) => e.url)).toEqual([
      'https://norde.com.ar/',
      'https://norde.com.ar/propiedades',
      'https://norde.com.ar/propiedades/ph-4-ambientes-liniers-dep0002',
      'https://norde.com.ar/emprendimientos',
      'https://norde.com.ar/emprendimientos/listado',
      'https://norde.com.ar/emprendimientos/torre-gurruchaga-emp0001',
      'https://norde.com.ar/tasar-mi-propiedad',
      'https://norde.com.ar/contacto',
      'https://norde.com.ar/blog',
      'https://norde.com.ar/blog/categoria/alquilar',
      'https://norde.com.ar/blog/aumento-ipc',
      'https://norde.com.ar/blog/vivir-en-palermo',
      'https://norde.com.ar/privacidad',
    ]);
  });

  it('dates the blog with its latest post', () => {
    const sitemap = buildSitemap(SITE, {
      posts: [
        { slug: 'a', updatedAt: '2026-09-10T00:00:00.000Z' },
        { slug: 'b', updatedAt: '2026-09-20T00:00:00.000Z' },
      ],
      categories: [],
      properties: [],
      developments: [],
    });
    expect(sitemap[6]?.lastModified).toBe('2026-09-20T00:00:00.000Z');
  });

  it('works without posts', () => {
    const sitemap = buildSitemap(SITE, {
      posts: [],
      categories: [],
      properties: [],
      developments: [],
    });
    expect(sitemap).toHaveLength(8);
    expect(sitemap[6]).not.toHaveProperty('lastModified');
  });
});
