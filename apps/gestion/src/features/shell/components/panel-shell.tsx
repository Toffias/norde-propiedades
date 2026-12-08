'use client';

import type { SessionProfile } from '@norde/core/identity/contracts';
import type { GlobalSearchKind } from '@norde/core/reporting/contracts';
import type { CompanyBrandView } from '@norde/core/settings/contracts';
import { AccountMenu } from '@norde/ui/components/account-menu';
import { AppIsotype, AppLogo } from '@norde/ui/components/app-logo';
import { AppShell } from '@norde/ui/components/app-shell';
import { DropdownMenuItem } from '@norde/ui/components/dropdown-menu';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbSeparator,
} from '@norde/ui/components/breadcrumb';
import { isActiveSubItem, NavList, type NavLinkComponent } from '@norde/ui/components/nav-list';
import { toast } from '@norde/ui/components/sonner';
import { ThemeSwitcher } from '@norde/ui/components/theme-switcher';
import { isActivePath } from '@norde/ui/lib/nav';
import { cn } from '@norde/ui/lib/utils';
import type { Route } from 'next';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { UserRoundIcon } from 'lucide-react';
import { Fragment, useState, type ReactNode } from 'react';

import { authClient } from '../../../lib/auth-client';
import { UNEXPECTED_ERROR_MESSAGE } from '../../../lib/errors';
import {
  canOpenPath,
  navigationWithCounts,
  PANEL_NAVIGATION,
  SIDEBAR_COLLAPSED,
  SIDEBAR_COOKIE,
  type NavCounts,
  visibleNavigation,
} from '../navigation';
import { FallbackImage } from '../../properties/components/property-photo';
import { GlobalSearch } from './global-search';
import { HelpTourButton } from './help-tour-button';
import { NotificationBell } from './notification-bell';

const NavLink: NavLinkComponent = ({ href, className, onClick, children, ...aria }) => (
  // Rutas de `PANEL_NAVIGATION`: typedRoutes no puede verificar los strings del array.
  <Link href={href as Route} className={className} {...(onClick ? { onClick } : {})} {...aria}>
    {children}
  </Link>
);

const ONE_YEAR_IN_SECONDS = 60 * 60 * 24 * 365;

/** El item del menú en el que se está y, si tiene submenú, el subitem. */
function currentSection(pathname: string): readonly string[] {
  const item = PANEL_NAVIGATION.flatMap((group) => group.items).find((entry) =>
    isActivePath(pathname, entry.href),
  );
  if (item === undefined) return [];
  const child = item.children?.find((entry) => isActiveSubItem(pathname, entry));
  return child === undefined ? [item.label] : [item.label, child.label];
}

/**
 * El logo cargado en Mi empresa > General. El menú lateral es oscuro en los dos temas: usa el logo
 * para fondos oscuros y, si no hay, el común.
 */
function brandLogoSrc(brand: CompanyBrandView | undefined): string | undefined {
  if (brand === undefined) return undefined;
  const logo =
    brand.darkLogoVersion === undefined
      ? brand.logoVersion === undefined
        ? undefined
        : { which: 'company', version: brand.logoVersion }
      : { which: 'company-dark', version: brand.darkLogoVersion };
  if (logo === undefined) return undefined;
  return `/mi-empresa/logo/${logo.which}?v=${encodeURIComponent(logo.version)}`;
}

/**
 * Menú expandido: con un logo cargado, el logo solo, centrado y sin el nombre ni la bajada. Sin
 * logo (o si no carga), el isotipo y el nombre de Norde.
 */
function SidebarBrand({ brand }: { readonly brand: CompanyBrandView | undefined }) {
  const src = brandLogoSrc(brand);
  const fallback = <AppLogo onSidebar />;
  if (brand === undefined || src === undefined) return fallback;
  return (
    <span className="flex min-w-0 flex-1 justify-center">
      <FallbackImage
        key={src}
        src={src}
        alt={brand.name}
        className="h-10 w-full object-contain"
        fallback={fallback}
      />
    </span>
  );
}

/** Menú contraído: el logo cargado reemplaza al isotipo de Norde (que vuelve si no carga). */
function CollapsedBrand({ brand }: { readonly brand: CompanyBrandView | undefined }) {
  const src = brandLogoSrc(brand);
  if (brand === undefined || src === undefined) return <AppLogo variant="compact" />;
  return (
    <AppLogo
      variant="compact"
      name={brand.name}
      mark={
        <FallbackImage
          key={src}
          src={src}
          className="h-7 w-7 shrink-0 rounded-md object-contain"
          fallback={<AppIsotype className="h-7 w-7" />}
        />
      }
    />
  );
}

export function PanelShell({
  profile,
  initiallyCollapsed,
  allowedPaths,
  counts,
  searchKinds,
  notifications,
  brand,
  children,
}: {
  readonly profile: SessionProfile;
  readonly initiallyCollapsed: boolean;
  /**
   * Las rutas del menú que quien entra puede abrir (`allowedPaths` de `route-access.ts`): el resto
   * no se muestra. La autorización la sigue decidiendo cada página.
   */
  readonly allowedPaths: readonly string[];
  readonly counts: NavCounts;
  readonly searchKinds: readonly GlobalSearchKind[];
  /**
   * La campana: los avisos sin leer de quien entra, sus procesos en segundo plano en curso y si
   * puede ver los de todos.
   */
  readonly notifications: {
    readonly unread: number;
    readonly activeTasks: number;
    readonly canSeeAllTasks: boolean;
  };
  readonly brand: CompanyBrandView | undefined;
  readonly children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(initiallyCollapsed);
  const section = currentSection(pathname);

  function changeCollapsed(next: boolean) {
    setCollapsed(next);
    // Preferencia de pantalla, no un dato: va en una cookie para que el servidor la respete.
    const value = next ? SIDEBAR_COLLAPSED : 'expanded';
    document.cookie = `${SIDEBAR_COOKIE}=${value}; path=/; max-age=${String(ONE_YEAR_IN_SECONDS)}; samesite=lax`;
  }

  async function signOut() {
    const { error } = await authClient.signOut();
    if (error) {
      toast.error(UNEXPECTED_ERROR_MESSAGE);
      return;
    }
    router.replace('/ingresar');
    router.refresh();
  }

  return (
    <AppShell
      brand={<SidebarBrand brand={brand} />}
      collapsedBrand={<CollapsedBrand brand={brand} />}
      collapsed={collapsed}
      onCollapsedChange={changeCollapsed}
      renderNavigation={(onNavigate, compact) => (
        <NavList
          groups={navigationWithCounts(counts, visibleNavigation(allowedPaths))}
          pathname={pathname}
          linkComponent={NavLink}
          collapsed={compact ?? false}
          {...(onNavigate ? { onNavigate } : {})}
        />
      )}
      breadcrumb={
        section.length > 0 && (
          <Breadcrumb>
            <BreadcrumbList className="flex-nowrap">
              {section.map((label, index) => (
                <Fragment key={label}>
                  {index > 0 && <BreadcrumbSeparator />}
                  <BreadcrumbItem
                    className={cn(index === section.length - 1 && 'font-semibold text-foreground')}
                  >
                    {label}
                  </BreadcrumbItem>
                </Fragment>
              ))}
            </BreadcrumbList>
          </Breadcrumb>
        )
      }
      actions={
        <>
          <GlobalSearch initialKinds={searchKinds} />
          <NotificationBell
            initialUnread={notifications.unread}
            initialActive={notifications.activeTasks}
            canSeeAllTasks={notifications.canSeeAllTasks}
          />
          <ThemeSwitcher />
          {canOpenPath(pathname, allowedPaths) && <HelpTourButton />}
          <AccountMenu
            name={profile.name}
            email={profile.email}
            roles={profile.roles.map((role) => role.name)}
            onSignOut={() => void signOut()}
          >
            <DropdownMenuItem asChild>
              <Link href="/mi-cuenta">
                <UserRoundIcon className="h-4 w-4" />
                Mi cuenta
              </Link>
            </DropdownMenuItem>
          </AccountMenu>
        </>
      }
    >
      {children}
    </AppShell>
  );
}
