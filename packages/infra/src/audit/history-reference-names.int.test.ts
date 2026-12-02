import { Property, type PropertyId } from '@norde/core/properties';
import { parseId, type Result } from '@norde/core/shared';
import { describe, expect, it } from 'vitest';

import { insertTestBranch, useTestDatabase } from '../../test/database';
import { clients, roles, users } from '../db/schema';
import { DrizzlePropertyRepository } from '../properties/drizzle-property-repository';
import { UuidV7IdGenerator } from '../shared/uuid-v7-id-generator';

import { DrizzleHistoryReferenceNames } from './drizzle-history-reference-names';

const db = useTestDatabase();
const ids = new UuidV7IdGenerator();
const CAMILA = '00000000-0000-7000-8000-0000000000a1';
const NORTH = '00000000-0000-7000-8000-0000000000b1';
const NOW = new Date('2026-10-01T12:00:00Z');
const stamps = { createdAt: NOW, updatedAt: NOW, createdBy: CAMILA, updatedBy: CAMILA };

function unwrap<T, E>(result: Result<T, E>): T {
  if (result.isErr()) throw new Error(`Expected Ok: ${JSON.stringify(result.error)}`);
  return result.value;
}

async function aProperty(code: string): Promise<PropertyId> {
  const property = unwrap(
    Property.create({
      id: unwrap(parseId<'Property'>(ids.next())),
      code,
      kind: 'apartment',
      operation: { operation: 'sale', currency: 'USD', priceCents: 12_800_000n },
      address: {
        street: 'Miralla',
        streetNumber: '745',
        floor: undefined,
        unit: undefined,
        neighborhood: 'Villa Luro',
        city: 'CABA',
        province: 'Buenos Aires',
      },
      publishAddress: undefined,
      portalTitle: undefined,
      coordinates: undefined,
      locationId: undefined,
      producerUserId: CAMILA,
      branchId: NORTH,
      now: NOW,
    }),
  );
  await new DrizzlePropertyRepository(db, ids).save(property, CAMILA);
  return property.id;
}

async function aClient(values: { name: string | null; companyName?: string; deleted?: boolean }) {
  const id = ids.next();
  await db.insert(clients).values({
    id,
    name: values.name,
    companyName: values.companyName ?? null,
    agentId: CAMILA,
    branchId: NORTH,
    deletedAt: values.deleted === true ? NOW : null,
    ...stamps,
  });
  return id;
}

describe('DrizzleHistoryReferenceNames', () => {
  it('names users, branches, contacts, properties and roles, also the deleted ones', async () => {
    const branch = await insertTestBranch(db);
    await db.insert(users).values({
      id: CAMILA,
      email: 'camila.refs@example.com',
      name: 'Camila Pérez',
      branchId: branch,
      ...stamps,
    });
    const role = ids.next();
    await db.insert(roles).values({ id: role, key: `role-${role}`, name: 'Agente', ...stamps });
    const ana = await aClient({ name: 'Ana Ref' });
    const company = await aClient({ name: null, companyName: 'Acme SA' });
    const trashed = await aClient({ name: 'Beto Ref', deleted: true });
    const property = await aProperty('P-REF-1');
    const erased = ids.next();

    const names = await new DrizzleHistoryReferenceNames(db).names(
      new Map([
        ['user', [CAMILA]],
        ['branch', [branch]],
        ['client', [ana, company, trashed, erased, 'not-a-uuid']],
        ['property', [property]],
        ['role', [role]],
      ] as const),
    );

    const found = Object.fromEntries(names);
    expect(found[branch]).toMatch(/^Sucursal /);
    expect(found[property]).toMatch(/^P-REF-1 · /);
    expect(found).toMatchObject({
      [CAMILA]: 'Camila Pérez',
      [ana]: 'Ana Ref',
      [company]: 'Acme SA',
      [trashed]: 'Beto Ref',
      [role]: 'Agente',
    });
    expect(Object.keys(found)).toHaveLength(7);
  });
});
