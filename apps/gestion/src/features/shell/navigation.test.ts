import { describe, expect, it } from 'vitest';

import { canOpenPath, navigationWithCounts, visibleNavigation } from './navigation';

function item(href: string, counts: Parameters<typeof navigationWithCounts>[0]) {
  return navigationWithCounts(counts)
    .flatMap((group) => group.items)
    .find((entry) => entry.href === href);
}

describe('navigationWithCounts', () => {
  it('labels each counter by what it counts', () => {
    expect(item('/oportunidades', { '/oportunidades': 2 })).toMatchObject({
      count: 2,
      countLabel: '2 nuevas asignadas',
    });
    expect(item('/consultas', { '/consultas': 1 })).toMatchObject({
      count: 1,
      countLabel: '1 sin asignar',
    });
  });

  it('shows no counter at zero', () => {
    expect(item('/consultas', { '/consultas': 0 })).not.toHaveProperty('count');
  });
});

describe('visibleNavigation', () => {
  it('drops the items it cannot open and the groups left empty', () => {
    const groups = visibleNavigation(['/', '/contactos', '/propiedades']);

    expect(groups.map((group) => group.label)).toEqual(['General', 'Comercial', 'Cartera']);
    expect(groups.flatMap((group) => group.items).map((entry) => entry.label)).toEqual([
      'Inicio',
      'Contactos',
      'Propiedades',
    ]);
  });

  it('lists Alquileres and Caja in Comercial', () => {
    const groups = visibleNavigation(['/', '/alquileres', '/caja']);

    expect(groups.map((group) => [group.label, group.items.map((e) => e.label)])).toEqual([
      ['General', ['Inicio']],
      ['Comercial', ['Alquileres', 'Caja']],
    ]);
  });

  it('keeps only the Mi empresa groups with an allowed section, leading to the first one', () => {
    const groups = visibleNavigation(['/', '/mi-empresa', '/mi-empresa/roles']);
    const company = groups.flatMap((group) => group.items).find((e) => e.href === '/mi-empresa');

    expect(company?.children?.map((child) => [child.label, child.href])).toEqual([
      ['Equipo', '/mi-empresa/roles'],
    ]);
  });
});

describe('Búsquedas', () => {
  it('sits in Comercial, after Consultas', () => {
    const groups = visibleNavigation(['/', '/consultas', '/busquedas']);
    const comercial = groups.find((group) => group.label === 'Comercial');
    expect(comercial?.items.map((entry) => entry.href)).toEqual(['/consultas', '/busquedas']);
  });
});

describe('canOpenPath', () => {
  const allowed = ['/', '/contactos', '/mi-empresa', '/mi-empresa/roles'];

  it('checks the menu screen the route belongs to', () => {
    expect(canOpenPath('/contactos/123', allowed)).toBe(true);
    expect(canOpenPath('/oportunidades', allowed)).toBe(false);
    expect(canOpenPath('/mi-empresa/roles', allowed)).toBe(true);
    expect(canOpenPath('/mi-empresa/general', allowed)).toBe(false);
  });

  it('lets through the routes outside the menu', () => {
    expect(canOpenPath('/mi-cuenta', allowed)).toBe(true);
  });
});
