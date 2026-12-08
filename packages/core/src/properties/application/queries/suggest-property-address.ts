import { err, ok, type Actor, type ForbiddenError, type Result } from '../../../shared';
import {
  SuggestPropertyAddressInputSchema,
  type PropertyAddressSuggestion,
  type SuggestPropertyAddressInput,
} from '../../contracts';
import { Coordinates } from '../../domain/coordinates';
import { catalogPlaceNames, type CatalogPlaceNames } from '../../domain/geocoded-place';
import { suggestPublishAddress } from '../../domain/listing-text';
import { locationPlace, type Location } from '../../domain/location';
import type { Geocoder } from '../ports/geocoder';
import type { PropertiesTransaction, PropertiesUnitOfWork } from '../ports/properties-transaction';
import type { InvalidInputError } from '../property-support';

export type SuggestPropertyAddressError = ForbiddenError | InvalidInputError;

/** El país raíz del catálogo de ubicaciones. */
const CATALOG_COUNTRY = 'Argentina';

/**
 * Mientras se carga el alta: con la calle y la altura sugiere la dirección para publicar (la altura
 * redondeada), las coordenadas y la ubicación, para que el formulario las complete solo. Busca la
 * ubicación en el catálogo sin crear nada; lo que no está queda como texto para cargarlo a mano.
 * Si el mapa no encuentra la dirección o el servicio falla, igual sugiere la dirección para publicar.
 */
export class SuggestPropertyAddress {
  constructor(
    private readonly deps: { readonly uow: PropertiesUnitOfWork; readonly geocoder: Geocoder },
  ) {}

  async execute(
    input: SuggestPropertyAddressInput,
    actor: Actor,
  ): Promise<Result<PropertyAddressSuggestion, SuggestPropertyAddressError>> {
    if (!actor.can('properties:create')) return err({ type: 'Forbidden' });
    const parsed = SuggestPropertyAddressInputSchema.safeParse(input);
    if (!parsed.success) {
      return err({ type: 'InvalidInput', issues: parsed.error.issues.map((i) => i.message) });
    }
    const { street, streetNumber } = parsed.data;
    const publishAddress = suggestPublishAddress(street, streetNumber);
    const empty = { neighborhood: '', city: '', province: '', country: '' };

    const located = await this.deps.geocoder.locate({
      street,
      streetNumber,
      neighborhood: '',
      city: '',
      province: '',
    });
    if (located.isErr()) {
      return ok({
        publishAddress,
        outcome: 'failed',
        coordinates: undefined,
        location: undefined,
        place: empty,
      });
    }
    const found = located.value;
    const valid = found && Coordinates.create(found.latitude, found.longitude);
    if (found === undefined || valid === undefined || valid.isErr()) {
      return ok({
        publishAddress,
        outcome: 'not_found',
        coordinates: undefined,
        location: undefined,
        place: empty,
      });
    }

    const names = found.place === undefined ? undefined : catalogPlaceNames(found.place);
    const location =
      names === undefined ? undefined : await this.deps.uow.run((tx) => findInCatalog(tx, names));
    return ok({
      publishAddress,
      outcome: 'found',
      coordinates: { latitude: found.latitude, longitude: found.longitude },
      location,
      place: {
        neighborhood: names?.neighborhood ?? '',
        city: names?.city ?? '',
        province: names?.province ?? '',
        country: found.place?.country?.trim() ?? '',
      },
    });
  }
}

/** El nivel más preciso del catálogo con esos nombres: el barrio, o la localidad si el barrio no está. */
async function findInCatalog(
  tx: PropertiesTransaction,
  names: CatalogPlaceNames,
): Promise<PropertyAddressSuggestion['location']> {
  if (names.province === '' || names.city === '') return undefined;
  const country = await tx.locations.findSibling(undefined, CATALOG_COUNTRY);
  const province = country && (await tx.locations.findSibling(country.id, names.province));
  const city = province && (await tx.locations.findSibling(province.id, names.city));
  if (!country || !province || !city) return undefined;
  const neighborhood =
    names.neighborhood === ''
      ? undefined
      : await tx.locations.findSibling(city.id, names.neighborhood);
  const chosen: Location = neighborhood ?? city;
  const ancestors = [country, province, ...(neighborhood ? [city] : [])].map((l) => l.name);
  return { id: chosen.id, name: chosen.name, place: locationPlace(ancestors) };
}
