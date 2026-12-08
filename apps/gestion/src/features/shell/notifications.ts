import type { NotificationRow, NotificationTypeValue } from '@norde/core/notifications/contracts';

// Cómo se muestran en la campana de la barra los avisos a quien entra (#112).

/** Cada cuánto se vuelve a contar las no leídas con la campana cerrada. */
export const UNREAD_POLL_MS = 60_000;

const SUBJECTS: Readonly<
  Record<
    Exclude<NotificationTypeValue, 'client.assigned' | 'search.subscribed' | 'opportunity.overdue'>,
    string
  >
> = {
  'opportunity.assigned': 'una oportunidad',
  'inquiry.assigned': 'una consulta',
};

/** "Te asignaron una consulta de Ana Pérez". El nombre es el de hoy, no el de cuando se asignó. */
export function notificationText(row: NotificationRow): string {
  const name = row.client?.name;
  if (row.type === 'search.subscribed') {
    const who =
      name ??
      (row.client === undefined ? 'Un contacto que ya no existe' : 'Un contacto sin nombre');
    return `${who} se suscribió a una búsqueda desde la web`;
  }
  if (row.type === 'opportunity.overdue') {
    const whose =
      name ??
      (row.client === undefined ? 'un contacto que ya no existe' : 'un contacto sin nombre');
    return `Venció el plazo de la oportunidad de ${whose}: movela de estado`;
  }
  if (row.type === 'client.assigned') {
    if (name !== undefined) return `Te asignaron el contacto ${name}`;
    return row.client === undefined
      ? 'Te asignaron un contacto que ya no existe'
      : 'Te asignaron un contacto sin nombre';
  }
  const who =
    name ?? (row.client === undefined ? 'un contacto que ya no existe' : 'un contacto sin nombre');
  return `Te asignaron ${SUBJECTS[row.type]} de ${who}`;
}

/**
 * A dónde lleva: la ficha del contacto (las oportunidades y las consultas asignadas, en su pestaña
 * de oportunidades; la suscripción, en la de búsquedas). Sin contacto, a ningún lado.
 */
export function notificationHref(row: NotificationRow): string | undefined {
  if (row.client === undefined) return undefined;
  const ficha = `/contactos/${row.client.id}`;
  if (row.type === 'client.assigned') return ficha;
  return row.type === 'search.subscribed' ? `${ficha}?tab=busquedas` : `${ficha}?tab=oportunidades`;
}

/** Dónde recuerda el navegador el último día en que se abrieron solos los avisos (#272). */
export const NOTICES_SHOWN_DAY_KEY = 'norde:notices-shown-day';

/** El día de Buenos Aires (`AAAA-MM-DD`): el panel se abre solo una vez por día. */
export function buenosAiresDay(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/**
 * La primera vez que se entra al panel en el día, si hay avisos sin leer, la campana se abre sola
 * en "Avisos" (#272): obliga a ver lo vencido y lo asignado.
 */
export function shouldAutoOpenNotices(input: {
  readonly unread: number;
  readonly lastShownDay: string | null;
  readonly today: string;
}): boolean {
  return input.unread > 0 && input.lastShownDay !== input.today;
}

/** El número de la campana: "99+" de ahí para arriba. */
export function badgeCount(count: number): string {
  return count > 99 ? '99+' : String(count);
}
