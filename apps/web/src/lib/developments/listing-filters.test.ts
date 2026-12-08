import { describe, expect, it } from 'vitest';

import {
  developmentsHref,
  developmentsTitle,
  isDevelopmentListIndexable,
  parseDevelopmentFilters,
  toDevelopmentSearchInput,
} from './listing-filters';

const LOCATION_ID = '01900000-0000-7000-8000-0000000000ab';

describe('parseDevelopmentFilters', () => {
  it('reads the type, construction status, sort and page from the URL', () => {
    expect(
      parseDevelopmentFilters({
        tipo: 'barrio-cerrado',
        obra: 'en-pozo',
        orden: 'entrega',
        pagina: '3',
      }),
    ).toEqual({
      developmentType: 'gated_community',
      constructionStatus: 'pre_sale',
      sort: 'delivery_asc',
      page: 3,
    });
  });

  it('ignores invalid values instead of failing', () => {
    expect(
      parseDevelopmentFilters({
        tipo: 'castillo',
        obra: ['x'],
        ubicacion: 'mataderos',
        orden: 'precio',
        pagina: '-1',
      }),
    ).toEqual({ sort: 'newest', page: 1 });
  });

  it('reads the catalog location', () => {
    expect(parseDevelopmentFilters({ ubicacion: LOCATION_ID.toUpperCase() })).toEqual({
      locationId: LOCATION_ID,
      sort: 'newest',
      page: 1,
    });
  });
});

describe('developmentsHref', () => {
  it('writes only the non-default values, back on page 1 when a filter changes', () => {
    const filters = parseDevelopmentFilters({ obra: 'terminado', pagina: '2' });
    expect(developmentsHref(filters)).toBe('/emprendimientos/listado?obra=terminado');
    expect(developmentsHref(filters, { page: 2 })).toBe(
      '/emprendimientos/listado?obra=terminado&pagina=2',
    );
    expect(developmentsHref(filters, { constructionStatus: undefined })).toBe(
      '/emprendimientos/listado',
    );
    expect(developmentsHref(filters, { developmentType: 'lots', sort: 'delivery_asc' })).toBe(
      '/emprendimientos/listado?tipo=loteo&obra=terminado&orden=entrega',
    );
    expect(developmentsHref(parseDevelopmentFilters({}), { locationId: LOCATION_ID })).toBe(
      `/emprendimientos/listado?ubicacion=${LOCATION_ID}`,
    );
  });
});

describe('toDevelopmentSearchInput', () => {
  it('passes the filters, sort and page to the use case', () => {
    expect(
      toDevelopmentSearchInput(parseDevelopmentFilters({ tipo: 'edificio', pagina: '2' }), 12),
    ).toEqual({ developmentType: 'building', sort: 'newest', page: 2, pageSize: 12 });
    expect(
      toDevelopmentSearchInput(parseDevelopmentFilters({ ubicacion: LOCATION_ID }), 12),
    ).toEqual({ locationId: LOCATION_ID, sort: 'newest', page: 1, pageSize: 12 });
  });
});

describe('developmentsTitle', () => {
  it('names the listing after its filters', () => {
    expect(developmentsTitle(parseDevelopmentFilters({}))).toBe('Emprendimientos');
    expect(developmentsTitle(parseDevelopmentFilters({ obra: 'en-pozo', tipo: 'loteo' }))).toBe(
      'Emprendimientos en pozo · Loteo',
    );
    expect(
      developmentsTitle(parseDevelopmentFilters({ ubicacion: LOCATION_ID }), 'Mataderos'),
    ).toBe('Emprendimientos en Mataderos');
  });
});

describe('isDevelopmentListIndexable', () => {
  it('does not index another sort of the same listing', () => {
    expect(isDevelopmentListIndexable(parseDevelopmentFilters({ obra: 'en-pozo' }))).toBe(true);
    expect(isDevelopmentListIndexable(parseDevelopmentFilters({ orden: 'entrega' }))).toBe(false);
  });
});
