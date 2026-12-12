// Contracts del módulo reporting (`@norde/core/reporting/contracts`): importables desde el cliente.

import { z } from 'zod';

export const MIN_STATISTICS_MONTHS = 3;
export const MAX_STATISTICS_MONTHS = 24;
/** El reporte al propietario cubre como mucho un año. */
export const MAX_OWNER_REPORT_DAYS = 366;

export const PropertyStatisticsQuerySchema = z.object({
  propertyId: z.uuid(),
  months: z.coerce.number().int().min(MIN_STATISTICS_MONTHS).max(MAX_STATISTICS_MONTHS).default(12),
});
export type PropertyStatisticsInput = z.input<typeof PropertyStatisticsQuerySchema>;

/** Un mes del gráfico (`AAAA-MM`, en hora de Buenos Aires). */
export interface PropertyMonthlyActivity {
  readonly month: string;
  readonly emailSends: number;
  readonly whatsappSends: number;
  readonly inquiries: number;
}

export interface PortalPublicationStats {
  /** El portal y la cuenta (`mercadolibre`, `mercadolibre_developments`, `zonaprop`). */
  readonly portal: string;
  /** La operación del aviso, si el portal publica una por aviso (`sale`, `rent`…). */
  readonly operation: string | undefined;
  /** El aviso en el portal, si ya tiene link. */
  readonly permalink: string | undefined;
  /** `pending` / `published` / `paused` / `error` / `unpublished`. */
  readonly status: string;
  readonly publishedAt: Date | undefined;
  readonly views: number;
  readonly contacts: number;
  readonly favorites: number;
}

export interface PropertyStatistics {
  readonly totals: {
    readonly emailSends: number;
    readonly whatsappSends: number;
    readonly interested: number;
    readonly inquiries: number;
    readonly activePublications: number;
  };
  readonly monthly: readonly PropertyMonthlyActivity[];
  /** Etiquetas más frecuentes entre los clientes interesados. */
  readonly interestedProfile: readonly {
    readonly tagId: string;
    readonly name: string;
    readonly clients: number;
  }[];
  readonly publications: readonly PortalPublicationStats[];
}

export const OwnerReportQuerySchema = z
  .object({
    propertyId: z.uuid(),
    /** `AAAA-MM-DD`, inclusive. */
    from: z.iso.date(),
    to: z.iso.date(),
    /** El alta de la propiedad, para la columna "desde el alta". */
    since: z.date().optional(),
  })
  .refine((input) => input.from <= input.to, {
    message: 'La fecha de inicio tiene que ser anterior a la de fin.',
    path: ['to'],
  });
export type OwnerReportInput = z.input<typeof OwnerReportQuerySchema>;

/** Envíos y consultas de un tramo. */
export interface OwnerReportActivity {
  readonly emailSends: number;
  readonly whatsappSends: number;
  readonly inquiries: number;
}

/** Cuántas consultas llegaron por un canal (`web_form`, `mercadolibre`, `zonaprop`…). */
export interface OwnerReportChannelInquiries {
  readonly channel: string;
  readonly inquiries: number;
}

/** Lo que se le informa al propietario de un período: dónde está publicada y qué movimiento tuvo. */
export interface OwnerReport {
  readonly from: string;
  readonly to: string;
  readonly publications: readonly PortalPublicationStats[];
  readonly emailSends: number;
  readonly whatsappSends: number;
  readonly inquiries: number;
  /** Las consultas del período por el medio por el que llegaron, de más a menos (#267). */
  readonly inquiriesByChannel: readonly OwnerReportChannelInquiries[];
  readonly interested: number;
  /** Visitas y contactos sumados de todos los portales. */
  readonly portalViews: number;
  readonly portalContacts: number;
  /** Cada mes del período, también los que no tuvieron movimiento. */
  readonly monthly: readonly PropertyMonthlyActivity[];
  /**
   * El movimiento de los últimos 15 y 30 días y desde el alta, hasta el fin del período: la tabla
   * para comparar del reporte de Tokko.
   */
  readonly windows: {
    readonly last15Days: OwnerReportActivity;
    readonly last30Days: OwnerReportActivity;
    readonly sinceCreation: OwnerReportActivity & {
      /** El día del alta (o el inicio del período si no se conoce). */
      readonly from: string;
    };
  };
}

export * from './home';
export * from './global-search';
export * from './background-tasks';
export * from './publications';
export * from './system-health';
export * from './error-logs';
