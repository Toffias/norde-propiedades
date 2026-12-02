import type { HistoryReferenceNames, HistoryReferenceRequest } from '@norde/core/audit';
import type { HistoryReferenceKind } from '@norde/core/audit/contracts';
import { inArray, sql, type SQL } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';

import type { DbExecutor } from '../db/executor';
import {
  appraisals,
  branches,
  clients,
  clientTags,
  developments,
  locations,
  properties,
  propertyTags,
  roles,
  users,
} from '../db/schema';

// Las columnas `id` son `uuid`: un valor viejo o mal guardado haría fallar toda la consulta.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Hasta cuántos IDs de un tipo se nombran por página: el resto queda como "(borrado)". */
const MAX_IDS_PER_KIND = 500;

interface NameSource {
  readonly table: PgTable;
  readonly id: PgColumn;
  readonly name: SQL<string | null>;
}

// Los borrados lógicos se nombran igual: el historial cuenta lo que pasó, aunque ya no esté.
const SOURCES: Readonly<Record<HistoryReferenceKind, readonly NameSource[]>> = {
  user: [{ table: users, id: users.id, name: sql<string>`${users.name}` }],
  branch: [{ table: branches, id: branches.id, name: sql<string>`${branches.name}` }],
  client: [
    {
      table: clients,
      id: clients.id,
      name: sql<string | null>`coalesce(nullif(${clients.name}, ''), ${clients.companyName})`,
    },
  ],
  location: [{ table: locations, id: locations.id, name: sql<string>`${locations.name}` }],
  property: [
    {
      table: properties,
      id: properties.id,
      name: sql<string>`${properties.code} || ' · ' || coalesce(${properties.portalTitle}, ${properties.title})`,
    },
  ],
  development: [
    {
      table: developments,
      id: developments.id,
      name: sql<string>`${developments.code} || ' · ' || ${developments.name}`,
    },
  ],
  appraisal: [
    {
      table: appraisals,
      id: appraisals.id,
      name: sql<string>`${appraisals.code} || coalesce(' · ' || ${appraisals.address}, '')`,
    },
  ],
  // `tagIds` lo guardan propiedades, emprendimientos y contactos: los IDs no se repiten entre tablas.
  tag: [
    { table: propertyTags, id: propertyTags.id, name: sql<string>`${propertyTags.name}` },
    { table: clientTags, id: clientTags.id, name: sql<string>`${clientTags.name}` },
  ],
  role: [{ table: roles, id: roles.id, name: sql<string>`${roles.name}` }],
};

/** Los nombres de los IDs del historial: una consulta por tabla, por clave primaria. */
export class DrizzleHistoryReferenceNames implements HistoryReferenceNames {
  constructor(private readonly db: DbExecutor) {}

  async names(request: HistoryReferenceRequest): Promise<ReadonlyMap<string, string>> {
    const lookups = [...request].flatMap(([kind, requested]) => {
      const ids = requested.filter((id) => UUID.test(id)).slice(0, MAX_IDS_PER_KIND);
      if (ids.length === 0) return [];
      return SOURCES[kind].map((source) =>
        this.db
          .select({ id: source.id, name: source.name })
          .from(source.table)
          .where(inArray(source.id, ids)),
      );
    });
    const rows = (await Promise.all(lookups)).flat();
    const found = new Map<string, string>();
    for (const row of rows) {
      // `select` tipa el id según la columna: todas son `uuid`, que llega como texto.
      const id = String(row.id);
      if (row.name !== null && row.name !== '') found.set(id, row.name);
    }
    return found;
  }
}
