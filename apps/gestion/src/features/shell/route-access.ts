import type { Route } from 'next';

import type { CompanyFeatures } from '../../config/env';
import { COMPANY_GROUPS } from './company-navigation';

// Qué pantallas del menú puede abrir quien entra, para no mostrarle las que le van a decir "No podés
// ver esta sección". Cada regla repite el permiso que chequea el caso de uso que carga la pantalla
// (los pares "propio / de otros" alcanzan con cualquiera). Es solo para el menú: la autorización
// la sigue decidiendo el caso de uso de cada página.

/** `actor.can`, sin depender de la clase `Actor`. */
export type PermissionCheck = (permission: `${string}:${string}`) => boolean;

export interface RouteAccessContext {
  readonly can: PermissionCheck;
  readonly companyFeatures: CompanyFeatures;
  /** La difusión en portales está prendida (`PORTALS_ENABLED`). */
  readonly portalsEnabled: boolean;
}

type AccessRule = (context: RouteAccessContext) => boolean;

function anyOf(...permissions: readonly `${string}:${string}`[]): AccessRule {
  return ({ can }) => permissions.some((permission) => can(permission));
}

const SETTINGS_READ = anyOf('settings:read');
const PROPERTIES_READ = anyOf('properties:read');
const PORTALS = anyOf('portals:read', 'portals:publish', 'portals:manage');

/** Las pantallas del menú principal. Inicio no tiene regla: lo ve cualquiera. */
const PANEL_ROUTES: Readonly<Record<string, AccessRule>> = {
  '/noticias': anyOf('news:read'),
  '/oportunidades': anyOf(
    'opportunities:read',
    'opportunities:read-branch',
    'opportunities:read-all',
  ),
  '/contactos': anyOf('clients:read', 'clients:read-branch', 'clients:read-all'),
  '/consultas': anyOf('inquiries:read'),
  // Cruza las búsquedas de los contactos con la cartera: necesita ver las dos.
  '/busquedas': (context) =>
    anyOf('clients:read', 'clients:read-branch', 'clients:read-all')(context) &&
    PROPERTIES_READ(context),
  '/alquileres': anyOf('rentals:read'),
  '/caja': anyOf('cash:read'),
  '/propiedades': PROPERTIES_READ,
  '/emprendimientos': anyOf('developments:read'),
  '/tasaciones': anyOf('appraisals:read'),
  '/reservas': ({ can }) => can('reservations:read') && can('properties:read'),
  '/difusion': (context) => context.portalsEnabled && PORTALS(context),
};

const PORTAL_TRAFFIC: AccessRule = ({ portalsEnabled, can }) =>
  portalsEnabled && can('system-health:read') && can('portals:manage');

/** Las secciones de "Mi empresa". */
const COMPANY_ROUTES: Readonly<Record<string, AccessRule>> = {
  '/mi-empresa/general': SETTINGS_READ,
  '/mi-empresa/email': SETTINGS_READ,
  '/mi-empresa/respuestas-rapidas': anyOf('quick-replies:manage'),
  '/mi-empresa/marca-de-agua': SETTINGS_READ,
  '/mi-empresa/codigos': SETTINGS_READ,
  '/mi-empresa/portales': (context) => SETTINGS_READ(context) || PORTALS(context),
  '/mi-empresa/actividad-mercadolibre': PORTAL_TRAFFIC,
  '/mi-empresa/actividad-zonaprop': PORTAL_TRAFFIC,
  '/mi-empresa/ficha-pdf': SETTINGS_READ,
  '/mi-empresa/propiedades': anyOf('properties:read', 'settings:read'),
  '/mi-empresa/ubicaciones': PROPERTIES_READ,
  '/mi-empresa/caracteristicas': PROPERTIES_READ,
  '/mi-empresa/etiquetas': PROPERTIES_READ,
  '/mi-empresa/oportunidades': anyOf('settings:read', 'opportunities:read'),
  '/mi-empresa/usuarios': anyOf('users:read'),
  '/mi-empresa/roles': anyOf('roles:read', 'users:create', 'users:update'),
  '/mi-empresa/sucursales': anyOf('branches:read', 'users:create', 'users:update'),
  '/mi-empresa/equipos': anyOf('teams:read'),
  '/mi-empresa/archivos': anyOf('company-files:read'),
  '/mi-empresa/logs-ia': anyOf('ai-monitoring:read'),
  '/mi-empresa/logs-errores': anyOf('system-health:read'),
};

/**
 * Las rutas del menú (y de las secciones de "Mi empresa") que quien entra puede abrir. Una sección
 * de "Mi empresa" con su función apagada (#50) no está; "Mi empresa" está si alguna de sus
 * secciones lo está.
 */
export function allowedPaths(context: RouteAccessContext): readonly string[] {
  const panel = Object.entries(PANEL_ROUTES)
    .filter(([, rule]) => rule(context))
    .map(([path]) => path);
  const company = COMPANY_GROUPS.flatMap((group) => group.sections)
    .filter(
      (section) =>
        (section.feature === undefined || context.companyFeatures[section.feature]) &&
        (COMPANY_ROUTES[section.href]?.(context) ?? false),
    )
    .map((section) => section.href);
  return ['/', ...panel, ...(company.length > 0 ? ['/mi-empresa', ...company] : [])];
}

/** La primera sección de "Mi empresa" que puede abrir, adonde lleva `/mi-empresa`. */
export function firstCompanyPath(allowed: readonly string[]): Route | undefined {
  return COMPANY_GROUPS.flatMap((group) => group.sections)
    .map((section) => section.href)
    .find((href) => allowed.includes(href));
}
