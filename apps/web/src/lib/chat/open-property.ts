import { routes } from '../seo/routes';

const SLUG = /^[a-z0-9-]{1,200}$/;

/**
 * El slug de la ficha abierta (`/propiedades/<slug>`), para que el agente sepa de qué propiedad
 * habla el visitante. En el listado u otra página, `undefined`.
 */
export function openPropertySlug(pathname: string | null): string | undefined {
  const prefix = `${routes.properties()}/`;
  if (!pathname?.startsWith(prefix)) return undefined;
  const slug = pathname.slice(prefix.length).replace(/\/$/, '');
  return SLUG.test(slug) ? slug : undefined;
}
