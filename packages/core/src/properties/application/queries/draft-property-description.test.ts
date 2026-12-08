import { describe, expect, it } from 'vitest';

import { Actor, err } from '../../../shared';
import { unwrap, unwrapErr } from '../../../shared/testing';
import {
  BRANCH_ID,
  FakeDescriptionWriter,
  InMemoryPropertiesUnitOfWork,
  OTHER_USER_ID,
  PRODUCER_ID,
  PROPERTY_ID,
  propertySnapshot,
  StubPropertyDetailLookups,
  TEST_OUTSIDER,
} from '../../testing';
import { DraftPropertyDescription } from './draft-property-description';

const EDITOR = Actor.user(PRODUCER_ID, ['properties:read', 'properties:update']).withBranch(
  BRANCH_ID,
);
/** Edita solo las propias: la propiedad de prueba es del captador. */
const OTHER_EDITOR = Actor.user(OTHER_USER_ID, ['properties:read', 'properties:update']);

function setup(writer = new FakeDescriptionWriter()) {
  const uow = new InMemoryPropertiesUnitOfWork();
  uow.properties.rows.set(
    PROPERTY_ID,
    propertySnapshot({ locationId: '00000000-0000-7000-8000-0000000000c1', featureIds: ['f1'] }),
  );
  const useCase = new DraftPropertyDescription({
    uow,
    lookups: new StubPropertyDetailLookups(),
    writer,
  });
  return { uow, writer, useCase };
}

describe('DraftPropertyDescription', () => {
  it('writes a draft from the saved data and returns it as paragraphs', async () => {
    const { useCase, writer, uow } = setup();
    const draft = unwrap(
      await useCase.execute({ propertyId: PROPERTY_ID, length: 'medium', style: 'warm' }, EDITOR),
    );
    expect(draft.html).toBe('<p>Un departamento luminoso.</p><p>Cerca de todo.</p>');
    expect(writer.prompts[0]?.input).toContain('Ubicación: Palermo');
    expect(writer.prompts[0]?.input).toContain('Adicionales: Ítem f1');
    expect(writer.prompts[0]?.instructions).toContain('150 palabras');
    expect(uow.properties.rows.get(PROPERTY_ID)?.description).toBe('');
  });

  it('passes on a failure of the writer', async () => {
    const { useCase } = setup(new FakeDescriptionWriter(err({ type: 'DescriptionWriterFailed' })));
    expect(
      unwrapErr(
        await useCase.execute({ propertyId: PROPERTY_ID, length: 'short', style: 'warm' }, EDITOR),
      ),
    ).toEqual({ type: 'DescriptionWriterFailed' });
  });

  it('fails when the property does not exist', async () => {
    const { useCase } = setup();
    expect(
      unwrapErr(
        await useCase.execute(
          { propertyId: '00000000-0000-7000-8000-0000000000f9', length: 'short', style: 'warm' },
          EDITOR,
        ),
      ),
    ).toEqual({ type: 'PropertyNotFound' });
  });

  it('rejects an unknown style', async () => {
    const { useCase } = setup();
    const input: unknown = { propertyId: PROPERTY_ID, length: 'short', style: 'poetic' };
    expect(
      unwrapErr(
        await useCase.execute(
          // @ts-expect-error: un estilo fuera de la lista, como llegaría de un cliente manipulado
          input,
          EDITOR,
        ),
      ),
    ).toMatchObject({ type: 'InvalidInput' });
  });

  it('only lets those who can edit the property ask for a draft', async () => {
    const { useCase, writer } = setup();
    const input = { propertyId: PROPERTY_ID, length: 'short', style: 'warm' } as const;
    expect(unwrapErr(await useCase.execute(input, TEST_OUTSIDER))).toEqual({ type: 'Forbidden' });
    expect(unwrapErr(await useCase.execute(input, OTHER_EDITOR))).toEqual({ type: 'Forbidden' });
    expect(writer.prompts).toHaveLength(0);
  });
});
