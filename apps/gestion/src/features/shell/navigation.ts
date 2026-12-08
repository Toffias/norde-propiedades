import type { NavGroup } from '@norde/ui/components/nav-list';
import { isActivePath } from '@norde/ui/lib/nav';
import {
  BuildingIcon,
  CalculatorIcon,
  CalendarCheckIcon,
  HomeIcon,
  InboxIcon,
  KeyRoundIcon,
  LandmarkIcon,
  MegaphoneIcon,
  NewspaperIcon,
  SearchCheckIcon,
  SettingsIcon,
  TargetIcon,
  UsersIcon,
  WalletIcon,
} from 'lucide-react';

import { COMPANY_NAV_ITEMS, companyNavItems } from './company-navigation';

// Módulos del panel (épica #1). Los contadores de Oportunidades y Consultas los pone el layout
// (`NavCounts`).

export const PANEL_NAVIGATION: readonly NavGroup[] = [
  {
    label: 'General',
    items: [
      { href: '/', label: 'Inicio', icon: HomeIcon },
      { href: '/noticias', label: 'Noticias', icon: NewspaperIcon },
    ],
  },
  {
    label: 'Comercial',
    items: [
      { href: '/oportunidades', label: 'Oportunidades', icon: TargetIcon },
      { href: '/contactos', label: 'Contactos', icon: UsersIcon },
      { href: '/consultas', label: 'Consultas', icon: InboxIcon },
      { href: '/busquedas', label: 'Búsquedas', icon: SearchCheckIcon },
      { href: '/alquileres', label: 'Alquileres', icon: KeyRoundIcon },
      { href: '/caja', label: 'Caja', icon: WalletIcon },
    ],
  },
  {
    label: 'Cartera',
    items: [
      { href: '/propiedades', label: 'Propiedades', icon: BuildingIcon },
      { href: '/emprendimientos', label: 'Emprendimientos', icon: LandmarkIcon },
      { href: '/tasaciones', label: 'Tasaciones', icon: CalculatorIcon },
      { href: '/reservas', label: 'Reservas', icon: CalendarCheckIcon },
      { href: '/difusion', label: 'Difusión', icon: MegaphoneIcon },
    ],
  },
  {
    label: 'Empresa',
    items: [
      { href: '/mi-empresa', label: 'Mi empresa', icon: SettingsIcon, children: COMPANY_NAV_ITEMS },
    ],
  },
];

/** Contadores del menú, por ruta (ej. nuevas asignadas en `/oportunidades`). */
export type NavCounts = Readonly<Partial<Record<string, number>>>;

/** Qué cuenta cada contador, para lectores de pantalla y el tooltip. */
const COUNT_LABELS: Readonly<Record<string, (count: number) => string>> = {
  '/oportunidades': (count) =>
    count === 1 ? '1 nueva asignada' : `${String(count)} nuevas asignadas`,
  '/consultas': (count) => (count === 1 ? '1 sin asignar' : `${String(count)} sin asignar`),
};

/**
 * El menú con solo lo que quien entra puede abrir (`allowedPaths` de `route-access.ts`): sin los
 * items prohibidos, sin los grupos que quedan vacíos y con el submenú de "Mi empresa" recortado.
 * Es solo para no ofrecer pantallas que van a decir "No podés ver esta sección": la autorización
 * la decide el caso de uso de cada página.
 */
export function visibleNavigation(
  allowed: readonly string[],
  groups: readonly NavGroup[] = PANEL_NAVIGATION,
): readonly NavGroup[] {
  return groups.flatMap((group) => {
    const items = group.items.flatMap((item) => {
      if (!allowed.includes(item.href)) return [];
      if (item.children === undefined) return [item];
      const children = item.href === '/mi-empresa' ? companyNavItems(allowed) : item.children;
      return children.length === 0 ? [] : [{ ...item, children }];
    });
    return items.length === 0 ? [] : [{ ...group, items }];
  });
}

/** El menú con sus contadores. */
export function navigationWithCounts(
  counts: NavCounts,
  groups: readonly NavGroup[] = PANEL_NAVIGATION,
): readonly NavGroup[] {
  return groups.map((group) => ({
    ...group,
    items: group.items.map((item) => {
      const count = counts[item.href];
      return count === undefined || count <= 0
        ? item
        : {
            ...item,
            count,
            countLabel: COUNT_LABELS[item.href]?.(count) ?? String(count),
          };
    }),
  }));
}

/** ¿La ruta cae en una pantalla del menú que quien entra puede abrir? Fuera del menú, sí. */
export function canOpenPath(pathname: string, allowed: readonly string[]): boolean {
  const routes = PANEL_NAVIGATION.flatMap((group) => group.items).flatMap((item) => [
    item.href,
    ...(item.children ?? []).flatMap((child) => [child.href, ...(child.activePaths ?? [])]),
  ]);
  const matching = routes.filter((href) => isActivePath(pathname, href));
  // La más específica: `/mi-empresa/roles` antes que `/mi-empresa`, `/` solo en Inicio.
  const route = matching.sort((a, b) => b.length - a.length)[0];
  return route === undefined || allowed.includes(route);
}

/** Cookie con el sidebar contraído: la lee el layout para renderizarlo igual desde el servidor. */
export const SIDEBAR_COOKIE = 'norde-sidebar';
export const SIDEBAR_COLLAPSED = 'collapsed';
