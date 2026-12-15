import { describe, expect, it } from 'vitest';

import { COMPANY_GROUPS } from './company-navigation';
import { allowedPaths, firstCompanyPath, type RouteAccessContext } from './route-access';

const ALL_ON = { watermark: true, referenceCodes: true, teams: true, customAttributes: true };

function context(
  permissions: readonly string[],
  overrides: Partial<RouteAccessContext> = {},
): RouteAccessContext {
  return {
    can: (permission) => permissions.includes(permission),
    companyFeatures: ALL_ON,
    portalsEnabled: true,
    ...overrides,
  };
}

describe('allowedPaths', () => {
  it.each(['/mi-empresa/actividad-mercadolibre', '/mi-empresa/actividad-zonaprop'])(
    'limits %s to portal administrators with system diagnostics enabled',
    (path) => {
      const admin = ['system-health:read', 'portals:manage'];
      expect(allowedPaths(context(admin))).toContain(path);
      expect(allowedPaths(context(['portals:manage']))).not.toContain(path);
      expect(allowedPaths(context(['system-health:read']))).not.toContain(path);
      expect(allowedPaths(context(admin, { portalsEnabled: false }))).not.toContain(path);
    },
  );
  it('always lets in to Inicio, and nothing else without permissions', () => {
    expect(allowedPaths(context([]))).toEqual(['/']);
  });

  it('lets in with any of the "own or others" permissions', () => {
    expect(allowedPaths(context(['opportunities:read-all']))).toContain('/oportunidades');
    expect(allowedPaths(context(['clients:read-branch']))).toContain('/contactos');
  });

  it('lets in to the sections still in development with their read permission', () => {
    expect(allowedPaths(context(['rentals:read']))).toEqual(['/', '/alquileres']);
    expect(allowedPaths(context(['cash:read']))).toEqual(['/', '/caja']);
    expect(allowedPaths(context(['cash:create']))).not.toContain('/caja');
  });

  it('needs both permissions the reservations list checks', () => {
    expect(allowedPaths(context(['reservations:read']))).not.toContain('/reservas');
    expect(allowedPaths(context(['reservations:read', 'properties:read']))).toContain('/reservas');
  });

  it('needs contacts and properties for Búsquedas', () => {
    expect(allowedPaths(context(['clients:read']))).not.toContain('/busquedas');
    expect(allowedPaths(context(['properties:read']))).not.toContain('/busquedas');
    expect(allowedPaths(context(['clients:read-all', 'properties:read']))).toContain('/busquedas');
  });

  it('hides Difusión while portals are off', () => {
    expect(allowedPaths(context(['portals:read']))).toContain('/difusion');
    expect(allowedPaths(context(['portals:read'], { portalsEnabled: false }))).not.toContain(
      '/difusion',
    );
  });

  it('shows Mi empresa with any of its sections, and only those', () => {
    const allowed = allowedPaths(context(['company-files:read']));
    expect(allowed).toContain('/mi-empresa');
    expect(allowed).toContain('/mi-empresa/archivos');
    expect(allowed).not.toContain('/mi-empresa/general');
    expect(firstCompanyPath(allowed)).toBe('/mi-empresa/archivos');
  });

  it('skips the company sections whose feature is off', () => {
    const permissions = ['teams:read', 'users:read'];
    expect(allowedPaths(context(permissions))).toContain('/mi-empresa/equipos');
    expect(
      allowedPaths(context(permissions, { companyFeatures: { ...ALL_ON, teams: false } })),
    ).not.toContain('/mi-empresa/equipos');
  });

  it('has a rule for every company section', () => {
    const everything = allowedPaths({ ...context([]), can: () => true });
    for (const section of COMPANY_GROUPS.flatMap((group) => group.sections)) {
      expect(everything).toContain(section.href);
    }
  });
});
