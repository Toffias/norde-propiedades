/** Replica `CONTACT_CHANNELS` del dominio: por dónde llegó un contacto. */
export const CONTACT_CHANNEL_VALUES = [
  'whatsapp',
  'web_chat',
  'web_form',
  'mercadolibre',
  'zonaprop',
  'argenprop',
  'referral',
  'phone_call',
  'office',
  // Portales que solo llegan desde la migración de Tokko (#17).
  'icasas',
  'properati',
  'olx',
  'liderprop',
  'enbuenosaires',
  'reporte_inmobiliario',
] as const;
export type ContactChannelValue = (typeof CONTACT_CHANNEL_VALUES)[number];

/**
 * Los canales por los que hoy entran contactos: los únicos que ofrecen los filtros y selectores.
 * Los demás quedan en `CONTACT_CHANNEL_VALUES` porque vienen de la migración de Tokko o de cargas
 * viejas, y se siguen mostrando en las filas que los tienen.
 */
export const ACTIVE_CONTACT_CHANNEL_VALUES = [
  'whatsapp',
  'web_chat',
  'web_form',
  'mercadolibre',
  'zonaprop',
] as const satisfies readonly ContactChannelValue[];
