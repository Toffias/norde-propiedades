import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { authorship, bytea, timestamps } from './columns';
import { coreSchema } from './core-schema';

/**
 * Lo enviado y recibido de un portal: registro técnico acotado, con una tabla por portal. Los
 * cuerpos ya vienen depurados antes de persistirlos.
 */
function portalTraffic(name: string, timeIndex: string) {
  return coreSchema.table(
    name,
    {
      id: uuid('id').defaultRandom().primaryKey(),
      occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
      direction: text('direction').notNull(),
      method: text('method').notNull(),
      path: text('path').notNull(),
      status: integer('status'),
      durationMs: integer('duration_ms').notNull(),
      requestId: text('request_id'),
      references: text('refs').notNull(),
      request: text('request').notNull(),
      response: text('response').notNull(),
    },
    (row) => [index(timeIndex).on(row.occurredAt, row.id)],
  );
}

export const mercadoLibreTraffic = portalTraffic('mercadolibre_traffic', 'ml_traffic_time_idx');
export const zonapropTraffic = portalTraffic('zonaprop_traffic', 'zonaprop_traffic_time_idx');

/** Cuenta de Norde en cada portal. */
export const portalAccounts = coreSchema.table('portal_accounts', {
  /** `mercadolibre`, `zonaprop`, `argenprop`, … */
  portal: text('portal').primaryKey(),
  isEnabled: boolean('is_enabled').notNull().default(false),
  isPaid: boolean('is_paid').notNull().default(false),
  /** Tokens OAuth cifrados con una clave del `env.ts`. Nunca en claro. */
  credentialsEncrypted: bytea('credentials_encrypted'),
  settings: jsonb('settings')
    .notNull()
    .default(sql`'{}'::jsonb`),
  connectedAt: timestamp('connected_at', { withTimezone: true }),
  connectedBy: text('connected_by'),
  /** Hasta cuándo se leyeron sin cortes los contactos de los avisos: la próxima lectura sigue de ahí. */
  leadsPulledAt: timestamp('leads_pulled_at', { withTimezone: true }),
  ...timestamps(),
  ...authorship(),
});

/** Publicación de una propiedad o un emprendimiento en un portal. */
export const portalListings = coreSchema.table(
  'portal_listings',
  {
    id: uuid('id').primaryKey(),
    portal: text('portal')
      .notNull()
      .references(() => portalAccounts.portal, { onDelete: 'restrict' }),
    /** Propiedad del módulo properties: solo el ID, sin foreign key entre módulos. */
    propertyId: uuid('property_id'),
    /** Emprendimiento del módulo properties: solo el ID, sin foreign key entre módulos. */
    developmentId: uuid('development_id'),
    /**
     * `sale` / `rent` / `temporary_rent`: un aviso por operación en los portales que las separan
     * (MercadoLibre). Vacío en los emprendimientos y en los avisos de una propiedad con todas sus
     * operaciones (Zonaprop).
     */
    operation: text('operation'),
    externalId: text('external_id'),
    permalink: text('permalink'),
    /** `simple` / `featured`. */
    listingType: text('listing_type').notNull().default('simple'),
    /** El plan del portal, en los que se elige entre los contratados (Zonaprop: `SIMPLE`, `HOME`…). */
    plan: text('plan'),
    /** `pending` / `published` / `paused` / `error` / `unpublished`: cómo quedó en el portal. */
    status: text('status').notNull().default('pending'),
    /** `active` / `paused` / `closed`: lo que se pidió. */
    intent: text('intent').notNull().default('active'),
    /** Huella de lo último que se mandó al portal: si no cambió, no se vuelve a mandar. */
    contentHash: text('content_hash'),
    /** Huella de las fotos que se mandaron: si no cambiaron, una edición reusa las del portal. */
    picturesHash: text('pictures_hash'),
    title: text('title'),
    alerts: jsonb('alerts')
      .notNull()
      .default(sql`'[]'::jsonb`),
    lastError: text('last_error'),
    retryCount: integer('retry_count').notNull().default(0),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    ...timestamps(),
    ...authorship(),
  },
  (t) => [
    check('portal_listings_single_owner', sql`num_nonnulls(property_id, development_id) = 1`),
    uniqueIndex('portal_listings_portal_property_operation_uq')
      .on(t.portal, t.propertyId, t.operation)
      .where(sql`property_id is not null`),
    // Sin operación el índice de arriba no alcanza (null ≠ null): un solo aviso por propiedad.
    uniqueIndex('portal_listings_portal_property_whole_uq')
      .on(t.portal, t.propertyId)
      .where(sql`property_id is not null and operation is null`),
    uniqueIndex('portal_listings_portal_development_uq')
      .on(t.portal, t.developmentId)
      .where(sql`development_id is not null`),
    uniqueIndex('portal_listings_portal_external_uq')
      .on(t.portal, t.externalId)
      .where(sql`external_id is not null`),
    index('portal_listings_portal_status_idx').on(t.portal, t.status),
    // El agente busca un aviso de Zonaprop por el número de su link (está en el permalink).
    index('portal_listings_portal_permalink_idx')
      .on(t.portal, t.permalink)
      .where(sql`permalink is not null`),
    // Difusión (#114): el listado de cada contador, de lo último que cambió hacia atrás.
    index('portal_listings_portal_status_updated_idx').on(t.portal, t.status, t.updatedAt, t.id),
    index('portal_listings_property_idx').on(t.propertyId),
    index('portal_listings_development_idx').on(t.developmentId),
    // Procesos en segundo plano (ADR 0040): las pendientes de sincronizar y las recién cambiadas.
    index('portal_listings_pending_idx')
      .on(t.updatedAt)
      .where(sql`status = 'pending'`),
    index('portal_listings_updated_idx').on(t.updatedAt),
  ],
);

export const portalListingDailyStats = coreSchema.table(
  'portal_listing_daily_stats',
  {
    listingId: uuid('listing_id')
      .notNull()
      .references(() => portalListings.id, { onDelete: 'cascade' }),
    date: date('date', { mode: 'string' }).notNull(),
    views: integer('views').notNull().default(0),
    contacts: integer('contacts').notNull().default(0),
    favorites: integer('favorites').notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    primaryKey({ columns: [t.listingId, t.date] }),
    index('portal_listing_daily_stats_date_idx').on(t.date),
  ],
);
