import { READ_OTHERS_BACKGROUND_TASKS } from '@norde/core/reporting';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';

import { getContainer } from '../../container';
import { PanelShell } from '../../features/shell/components/panel-shell';
import { SIDEBAR_COLLAPSED, SIDEBAR_COOKIE } from '../../features/shell/navigation';
import { loadAllowedPaths } from '../../features/shell/queries';
import { parseSearchKinds, SEARCH_KINDS_COOKIE } from '../../features/shell/search-kinds';
import { requireSession } from '../../lib/session';

// Toda ruta del panel exige sesión. La autorización de cada acción la decide su caso de uso.
export default async function PanelLayout({ children }: { readonly children: ReactNode }) {
  const { profile, actor } = await requireSession();
  // Con una contraseña temporal la sesión no tiene permisos: lo único que puede hacer es cambiarla.
  if (profile.mustChangePassword) redirect('/cambiar-contrasena');
  // Un administrador sin verificación en dos pasos tampoco: lo único que puede hacer es activarla
  // (ADR 0063).
  if (profile.mustSetUpTwoFactor) redirect('/verificacion-en-dos-pasos');
  const cookieStore = await cookies();
  const collapsed = cookieStore.get(SIDEBAR_COOKIE)?.value === SIDEBAR_COLLAPSED;
  const searchKinds = parseSearchKinds(cookieStore.get(SEARCH_KINDS_COOKIE)?.value);
  const { clients, inquiries, settings, backgroundTasks, notifications } = getContainer();
  // Las oportunidades nuevas asignadas a quien entra (lo que tiene pendiente de atender) y las
  // consultas sin asignar.
  // Y para la campana de la barra, sus avisos sin leer y los procesos que pidió y siguen en curso.
  // El menú muestra solo lo que puede abrir; cada página vuelve a decidirlo con su caso de uso.
  const [allowed, pending, unassigned, brand, tasks, unread] = await Promise.all([
    loadAllowedPaths(),
    clients.countPendingOpportunities.execute(actor),
    inquiries.countPendingInquiries.execute(actor),
    settings.getCompanyBrand.execute({}, actor),
    backgroundTasks.count.execute({}, actor),
    notifications.countUnread.execute(actor),
  ]);

  return (
    <PanelShell
      profile={profile}
      initiallyCollapsed={collapsed}
      allowedPaths={allowed}
      searchKinds={searchKinds}
      notifications={{
        unread: unread.isOk() ? unread.value.unread : 0,
        activeTasks: tasks.isOk() ? tasks.value.active : 0,
        // Solo para mostrar el selector: el caso de uso vuelve a verificar el permiso.
        canSeeAllTasks: actor.can(READ_OTHERS_BACKGROUND_TASKS),
      }}
      brand={brand.isOk() ? brand.value : undefined}
      counts={{
        '/oportunidades': pending.isOk() ? pending.value : 0,
        '/consultas': unassigned.isOk() ? unassigned.value : 0,
      }}
    >
      {children}
    </PanelShell>
  );
}
