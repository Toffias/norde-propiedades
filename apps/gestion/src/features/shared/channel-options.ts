import {
  ACTIVE_CONTACT_CHANNEL_VALUES,
  CONTACT_CHANNEL_LABELS,
} from '@norde/core/clients/contracts';

/**
 * Las opciones de un selector de canales: los activos hoy, más los ya elegidos que no lo son
 * (un enlace viejo o una regla guardada), para que se vean y se puedan sacar.
 */
export function channelOptions(
  selected: readonly string[],
): { readonly value: string; readonly label: string }[] {
  const active: readonly string[] = ACTIVE_CONTACT_CHANNEL_VALUES;
  const inactive = selected.filter((channel) => !active.includes(channel));
  return [...active, ...inactive].map((value) => ({
    value,
    label: CONTACT_CHANNEL_LABELS[value] ?? value,
  }));
}
