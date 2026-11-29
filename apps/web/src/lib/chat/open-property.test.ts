import { describe, expect, it } from 'vitest';

import { openPropertySlug } from './open-property';

describe('openPropertySlug', () => {
  it('reads the slug of an open listing', () => {
    expect(openPropertySlug('/propiedades/departamento-en-liniers-nap11928018')).toBe(
      'departamento-en-liniers-nap11928018',
    );
    expect(openPropertySlug('/propiedades/ph-en-floresta/')).toBe('ph-en-floresta');
  });

  it('ignores other pages', () => {
    expect(openPropertySlug('/')).toBeUndefined();
    expect(openPropertySlug('/propiedades')).toBeUndefined();
    expect(openPropertySlug('/propiedades/a/fotos')).toBeUndefined();
    expect(openPropertySlug(null)).toBeUndefined();
  });
});
