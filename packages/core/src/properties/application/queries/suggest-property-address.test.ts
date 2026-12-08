import { describe, expect, it } from 'vitest';

import { err, ok, parseId } from '../../../shared';
import { unwrap, unwrapErr } from '../../../shared/testing';
import type { LocationKind } from '../../domain/location';
import {
  FakeGeocoder,
  InMemoryPropertiesUnitOfWork,
  TEST_NOW,
  TEST_OUTSIDER,
  TEST_PRODUCER,
} from '../../testing';
import { SuggestPropertyAddress } from './suggest-property-address';

const COUNTRY = '00000000-0000-7000-8000-00000000d001';
const PROVINCE = '00000000-0000-7000-8000-00000000d002';
const CITY = '00000000-0000-7000-8000-00000000d003';
const PALERMO = '00000000-0000-7000-8000-00000000d004';

/** Argentina > CABA > CABA > Palermo, como lo carga la migración. */
function withLocations(uow: InMemoryPropertiesUnitOfWork) {
  const node = (id: string, parent: string | undefined, kind: LocationKind, name: string) => ({
    id: unwrap(parseId<'Location'>(id)),
    parentId: parent === undefined ? undefined : unwrap(parseId<'Location'>(parent)),
    kind,
    name,
    path: `/${id}/`,
    coordinates: undefined,
    createdAt: TEST_NOW,
    updatedAt: TEST_NOW,
  });
  uow.locations
    .add(node(COUNTRY, undefined, 'country', 'Argentina'))
    .add(node(PROVINCE, COUNTRY, 'province', 'CABA'))
    .add(node(CITY, PROVINCE, 'city', 'CABA'))
    .add(node(PALERMO, CITY, 'neighborhood', 'Palermo'));
}

function setup(geocoder: FakeGeocoder) {
  const uow = new InMemoryPropertiesUnitOfWork();
  withLocations(uow);
  return { geocoder, suggest: new SuggestPropertyAddress({ uow, geocoder }) };
}

const foundInPalermo = () =>
  new FakeGeocoder(
    ok({
      latitude: -34.5871,
      longitude: -58.4298,
      place: {
        neighborhood: 'Palermo',
        locality: 'Buenos Aires',
        province: 'Ciudad Autónoma de Buenos Aires',
        country: 'Argentina',
      },
    }),
  );

describe('SuggestPropertyAddress', () => {
  it('suggests the rounded address, the coordinates and the catalog neighborhood', async () => {
    const { suggest, geocoder } = setup(foundInPalermo());

    const result = unwrap(
      await suggest.execute({ street: 'Miralla', streetNumber: '825' }, TEST_PRODUCER),
    );

    expect(result).toEqual({
      publishAddress: 'Miralla al 800',
      outcome: 'found',
      coordinates: { latitude: -34.5871, longitude: -58.4298 },
      location: { id: PALERMO, name: 'Palermo', place: 'CABA, Buenos Aires, Argentina' },
      place: { neighborhood: 'Palermo', city: 'CABA', province: 'CABA', country: 'Argentina' },
    });
    expect(geocoder.requests[0]).toMatchObject({ street: 'Miralla', streetNumber: '825' });
  });

  it('falls back to the city when the neighborhood is not in the catalog', async () => {
    const { suggest } = setup(
      new FakeGeocoder(
        ok({
          latitude: -34.6,
          longitude: -58.4,
          place: { neighborhood: 'Barrio Nuevo', province: 'Ciudad Autónoma de Buenos Aires' },
        }),
      ),
    );

    const result = unwrap(await suggest.execute({ street: 'Calle Falsa' }, TEST_PRODUCER));

    expect(result.location).toEqual({ id: CITY, name: 'CABA', place: 'Buenos Aires, Argentina' });
    expect(result.place.neighborhood).toBe('Barrio Nuevo');
  });

  it('returns the texts without a catalog location when the province is not in the catalog', async () => {
    const { suggest } = setup(
      new FakeGeocoder(
        ok({
          latitude: -32.95,
          longitude: -60.65,
          place: { locality: 'Rosario', district: 'Departamento Rosario', province: 'Santa Fe' },
        }),
      ),
    );

    const result = unwrap(
      await suggest.execute({ street: 'Córdoba', streetNumber: '1500' }, TEST_PRODUCER),
    );

    expect(result.location).toBeUndefined();
    expect(result.place).toEqual({
      neighborhood: '',
      city: 'Rosario',
      province: 'Santa Fe',
      country: '',
    });
  });

  it('still suggests the address to publish when the map does not find it or fails', async () => {
    const notFound = setup(new FakeGeocoder(ok(undefined)));
    const failing = setup(new FakeGeocoder(err({ type: 'GeocodingFailed' })));
    const input = { street: 'Gurruchaga', streetNumber: '1834' };

    const missing = unwrap(await notFound.suggest.execute(input, TEST_PRODUCER));
    const failed = unwrap(await failing.suggest.execute(input, TEST_PRODUCER));

    expect(missing).toMatchObject({
      outcome: 'not_found',
      publishAddress: 'Gurruchaga al 1800',
      coordinates: undefined,
      location: undefined,
    });
    expect(failed).toMatchObject({ outcome: 'failed', publishAddress: 'Gurruchaga al 1800' });
  });

  it('rejects a street too short to search', async () => {
    const { suggest, geocoder } = setup(foundInPalermo());

    const error = unwrapErr(await suggest.execute({ street: 'Mi' }, TEST_PRODUCER));

    expect(error.type).toBe('InvalidInput');
    expect(geocoder.requests).toHaveLength(0);
  });

  it('requires permission to create properties', async () => {
    const { suggest } = setup(foundInPalermo());

    const error = unwrapErr(await suggest.execute({ street: 'Miralla' }, TEST_OUTSIDER));

    expect(error).toEqual({ type: 'Forbidden' });
  });
});
