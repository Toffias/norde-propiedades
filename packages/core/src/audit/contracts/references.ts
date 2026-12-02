// Los IDs que guarda el historial y cómo se nombran al mostrarlo (#247). `audit_log` referencia a
// otras entidades solo por ID; la consulta de historial los traduce en lote y los devuelve en
// `references`, y la UI los busca ahí.

import type { HistoryChange, HistoryValue } from './index';

export const HISTORY_REFERENCE_KINDS = [
  'user',
  'branch',
  'client',
  'location',
  'property',
  'development',
  'appraisal',
  'tag',
  'role',
] as const;
export type HistoryReferenceKind = (typeof HISTORY_REFERENCE_KINDS)[number];

/**
 * Qué guarda cada campo de tipo ID, por su último tramo (`media.<id>.x` → `x`). Vale para el campo
 * de primer nivel y para las claves de los objetos anidados (la derivación guarda `{ userId, weight }`).
 */
const REFERENCE_FIELDS: Readonly<Record<string, HistoryReferenceKind>> = {
  agentId: 'user',
  agentUserId: 'user',
  assignedAgentId: 'user',
  producerUserId: 'user',
  appraiserUserId: 'user',
  appraiserUserIds: 'user',
  managerUserId: 'user',
  maintenanceUserId: 'user',
  userId: 'user',
  branchId: 'branch',
  ownerBranchId: 'branch',
  reservationBranchId: 'branch',
  clientId: 'client',
  relatedClientId: 'client',
  mergedClientId: 'client',
  mergedIntoId: 'client',
  requesterClientId: 'client',
  ownerClientIds: 'client',
  commercialContactClientId: 'client',
  locationId: 'location',
  locationIds: 'location',
  propertyId: 'property',
  propertyIds: 'property',
  convertedPropertyId: 'property',
  unitId: 'property',
  developmentId: 'development',
  developmentIds: 'development',
  appraisalId: 'appraisal',
  tagIds: 'tag',
  roleIds: 'role',
};

/** Lo que muestra un ID que ya no existe (un contacto suprimido, una sucursal borrada). */
export const MISSING_REFERENCE_LABEL = '(borrado)';

/** El nombre de cada ID de la página: `{ [id]: 'Camila Pérez' }`. */
export type HistoryReferences = Readonly<Record<string, string>>;

/** Una página del historial con los nombres de los IDs que aparecen en sus cambios. */
export interface HistoryPage<T> {
  readonly items: readonly T[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly references: HistoryReferences;
}

/** Qué referencia un campo (`agentId` → usuario); `undefined` si no guarda IDs. */
export function historyReferenceKind(field: string): HistoryReferenceKind | undefined {
  return REFERENCE_FIELDS[field.split('.').at(-1) ?? field];
}

// `Array.isArray` no angosta las listas `readonly`.
function isList(value: HistoryValue): value is readonly HistoryValue[] {
  return Array.isArray(value);
}

function addIds(
  found: Map<HistoryReferenceKind, Set<string>>,
  kind: HistoryReferenceKind,
  value: HistoryValue,
): void {
  const ids = isList(value) ? value : [value];
  for (const id of ids) {
    if (typeof id !== 'string' || id === '') continue;
    const set = found.get(kind) ?? new Set<string>();
    set.add(id);
    found.set(kind, set);
  }
}

function walk(
  found: Map<HistoryReferenceKind, Set<string>>,
  field: string,
  value: HistoryValue,
): void {
  const kind = historyReferenceKind(field);
  if (kind !== undefined) {
    addIds(found, kind, value);
    return;
  }
  if (isList(value)) {
    for (const item of value) walk(found, '', item);
    return;
  }
  if (typeof value === 'object' && value !== null) {
    for (const [key, nested] of Object.entries(value)) walk(found, key, nested);
  }
}

/** Los IDs de unos cambios, agrupados por lo que referencian y sin repetir. */
export function collectHistoryReferenceIds(
  changes: Iterable<Readonly<Record<string, HistoryChange>>>,
): ReadonlyMap<HistoryReferenceKind, readonly string[]> {
  const found = new Map<HistoryReferenceKind, Set<string>>();
  for (const diff of changes) {
    for (const [field, change] of Object.entries(diff)) {
      walk(found, field, change.before);
      walk(found, field, change.after);
    }
  }
  return new Map([...found].map(([kind, ids]) => [kind, [...ids]]));
}

/** El nombre de un ID del historial, o `(borrado)` si ya no existe. */
export function historyReferenceLabel(references: HistoryReferences, id: string): string {
  return references[id] ?? MISSING_REFERENCE_LABEL;
}
