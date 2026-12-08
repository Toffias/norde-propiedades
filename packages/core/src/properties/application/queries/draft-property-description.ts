import { err, ok, type Actor, type ForbiddenError, type Result } from '../../../shared';
import {
  DraftPropertyDescriptionInputSchema,
  type DraftPropertyDescriptionInput,
} from '../../contracts';
import { descriptionFacts, descriptionPrompt, draftToHtml } from '../../domain/description-draft';
import type {
  DescriptionWriterFailedError,
  DescriptionWriterUnavailableError,
  PropertyDescriptionWriter,
} from '../ports/description-writer';
import type { PropertiesUnitOfWork } from '../ports/properties-transaction';
import type { PropertyDetailLookups } from '../ports/property-detail-lookups';
import {
  canEditProperties,
  invalidInput,
  loadForEdit,
  type InvalidInputError,
  type PropertyNotFoundError,
} from '../property-support';

export type DraftPropertyDescriptionError =
  | ForbiddenError
  | InvalidInputError
  | PropertyNotFoundError
  | DescriptionWriterFailedError
  | DescriptionWriterUnavailableError;

/**
 * "Completar con IA" (#268): un borrador de la descripción a partir de lo guardado en la ficha, con
 * el largo y el estilo elegidos. No guarda nada: el texto vuelve al formulario para revisarlo, y se
 * guarda (y audita) con `UpdatePropertyDescription`. Lo puede pedir quien puede editar la propiedad.
 */
export class DraftPropertyDescription {
  constructor(
    private readonly deps: {
      readonly uow: PropertiesUnitOfWork;
      readonly lookups: PropertyDetailLookups;
      readonly writer: PropertyDescriptionWriter;
    },
  ) {}

  async execute(
    input: DraftPropertyDescriptionInput,
    actor: Actor,
  ): Promise<Result<{ readonly html: string }, DraftPropertyDescriptionError>> {
    if (!canEditProperties(actor)) return err({ type: 'Forbidden' });
    const parsed = DraftPropertyDescriptionInputSchema.safeParse(input);
    if (!parsed.success) return err(invalidInput(parsed.error));
    const { propertyId, length, style } = parsed.data;

    const loaded = await this.deps.uow.run((tx) => loadForEdit(tx, actor, propertyId));
    if (loaded.isErr()) return err(loaded.error);
    const property = loaded.value.toSnapshot();
    const [locationPath, features] = await Promise.all([
      property.locationId === undefined ? [] : this.deps.lookups.locationPath(property.locationId),
      this.deps.lookups.features(property.featureIds),
    ]);
    const facts = descriptionFacts(property, {
      locationPath: locationPath.map((level) => level.name),
      features,
    });
    const written = await this.deps.writer.write(descriptionPrompt({ facts, length, style }));
    if (written.isErr()) return err(written.error);
    return ok({ html: draftToHtml(written.value) });
  }
}
