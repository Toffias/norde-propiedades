import { describe, expect, it } from 'vitest';

import { Actor } from '../../../shared';
import { FixedClock, unwrap, unwrapErr } from '../../../shared/testing';
import {
  BRANCH_ID,
  DEVELOPMENT_ID,
  developmentSnapshot,
  InMemoryPropertiesUnitOfWork,
  TEST_DEVELOPER,
  TEST_DEVELOPMENTS_MANAGER,
  TEST_NOW,
  TEST_OUTSIDER,
} from '../../testing';
import { SetDevelopmentFeatured } from './set-development-featured';

const OTHER_DEVELOPMENT = '00000000-0000-7000-8000-0000000000e9';

/** Edita los de su sucursal: no alcanza para destacar (toca al destacado de otro). */
const BRANCH_EDITOR = Actor.user('00000000-0000-7000-8000-0000000000a4', [
  'developments:read',
  'developments:update-branch',
]).withBranch(BRANCH_ID);

function setup(...developments: readonly Parameters<typeof developmentSnapshot>[0][]): {
  readonly uow: InMemoryPropertiesUnitOfWork;
  readonly feature: SetDevelopmentFeatured;
} {
  const uow = new InMemoryPropertiesUnitOfWork();
  for (const overrides of developments) {
    const snapshot = developmentSnapshot(overrides);
    uow.developments.rows.set(snapshot.id, snapshot);
  }
  return { uow, feature: new SetDevelopmentFeatured({ uow, clock: new FixedClock(TEST_NOW) }) };
}

function featuredOf(uow: InMemoryPropertiesUnitOfWork, id: string): boolean | undefined {
  return uow.developments.rows.get(id)?.featured;
}

describe('SetDevelopmentFeatured', () => {
  it('features a marketing development as an explicit action', async () => {
    const { uow, feature } = setup({ status: 'marketing' });

    unwrap(
      await feature.execute(
        { developmentId: DEVELOPMENT_ID, featured: true },
        TEST_DEVELOPMENTS_MANAGER,
      ),
    );

    expect(featuredOf(uow, DEVELOPMENT_ID)).toBe(true);
    expect(uow.developments.rows.get(DEVELOPMENT_ID)?.updatedAt).toEqual(TEST_NOW);
    expect(uow.audit.entries).toEqual([
      expect.objectContaining({
        action: 'development.featured',
        kind: 'action',
        entityId: DEVELOPMENT_ID,
        changes: { featured: { before: false, after: true } },
      }),
    ]);
    expect(uow.events.published.map((event) => event.type)).toEqual([
      'properties.development_changed',
    ]);
  });

  it('unfeatures the previous one: there is only one at a time', async () => {
    const { uow, feature } = setup(
      { status: 'marketing' },
      { id: OTHER_DEVELOPMENT, code: 'EMP0002', status: 'marketing', featured: true },
    );

    unwrap(
      await feature.execute(
        { developmentId: DEVELOPMENT_ID, featured: true },
        TEST_DEVELOPMENTS_MANAGER,
      ),
    );

    expect(featuredOf(uow, DEVELOPMENT_ID)).toBe(true);
    expect(featuredOf(uow, OTHER_DEVELOPMENT)).toBe(false);
    expect(uow.audit.entries.map((entry) => [entry.action, entry.entityId])).toEqual([
      ['development.unfeatured', OTHER_DEVELOPMENT],
      ['development.featured', DEVELOPMENT_ID],
    ]);
  });

  it('unfeatures it, and records nothing when nothing changes', async () => {
    const { uow, feature } = setup({ status: 'marketing', featured: true });
    const input = { developmentId: DEVELOPMENT_ID, featured: false };

    unwrap(await feature.execute(input, TEST_DEVELOPMENTS_MANAGER));
    unwrap(await feature.execute(input, TEST_DEVELOPMENTS_MANAGER));

    expect(featuredOf(uow, DEVELOPMENT_ID)).toBe(false);
    expect(uow.audit.entries).toEqual([
      expect.objectContaining({
        action: 'development.unfeatured',
        changes: { featured: { before: true, after: false } },
      }),
    ]);
  });

  it('only features a marketing development, and leaves the previous one untouched', async () => {
    const { uow, feature } = setup(
      { status: 'loading' },
      { id: OTHER_DEVELOPMENT, code: 'EMP0002', status: 'marketing', featured: true },
    );

    expect(
      unwrapErr(
        await feature.execute(
          { developmentId: DEVELOPMENT_ID, featured: true },
          TEST_DEVELOPMENTS_MANAGER,
        ),
      ),
    ).toEqual({ type: 'DevelopmentNotMarketing' });
    expect(featuredOf(uow, OTHER_DEVELOPMENT)).toBe(true);
    expect(uow.audit.entries).toEqual([]);
  });

  it('rejects one in the trash, an unknown one and an invalid input', async () => {
    const { feature } = setup({ status: 'marketing', deletedAt: TEST_NOW });

    expect(
      unwrapErr(
        await feature.execute(
          { developmentId: DEVELOPMENT_ID, featured: true },
          TEST_DEVELOPMENTS_MANAGER,
        ),
      ),
    ).toEqual({ type: 'DevelopmentInTrash' });
    expect(
      unwrapErr(
        await feature.execute(
          { developmentId: OTHER_DEVELOPMENT, featured: true },
          TEST_DEVELOPMENTS_MANAGER,
        ),
      ),
    ).toEqual({ type: 'DevelopmentNotFound' });
    expect(
      unwrapErr(
        await feature.execute({ developmentId: 'nope', featured: true }, TEST_DEVELOPMENTS_MANAGER),
      ),
    ).toMatchObject({ type: 'InvalidInput' });
  });

  it('requires editing every development', async () => {
    const { uow, feature } = setup({ status: 'marketing' });
    const input = { developmentId: DEVELOPMENT_ID, featured: true };

    for (const actor of [TEST_DEVELOPER, BRANCH_EDITOR, TEST_OUTSIDER]) {
      expect(unwrapErr(await feature.execute(input, actor))).toEqual({ type: 'Forbidden' });
    }
    expect(featuredOf(uow, DEVELOPMENT_ID)).toBe(false);
  });
});
