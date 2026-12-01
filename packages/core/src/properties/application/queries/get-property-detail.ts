import { err, ok, parseId, type Actor, type ForbiddenError, type Result } from '../../../shared';
import {
  GetPropertyDetailInputSchema,
  type GetPropertyDetailInput,
  type PropertyDetail,
} from '../../contracts';
import { cleanReferenceCode } from '../../domain/property';
import {
  isListedFor,
  isListedOnWeb,
  isUnreleased,
  type PublicAudience,
} from '../../domain/property-status';
import type { PropertySearchQuery } from '../ports/property-search-query';
import { toPropertyDetail } from '../property-mapper';

export type GetPropertyDetailError =
  | ForbiddenError
  /** No existe, está en la papelera o es un borrador que nunca se ofreció. */
  | { readonly type: 'PropertyNotFound' }
  /**
   * Existe pero ya no se muestra (vendida, despublicada; para el agente, también reservada). La web muestra "ya no está
   * disponible" con similares y `noindex`, en lugar de un 404 (doc 02 §4.2).
   */
  | {
      readonly type: 'PropertyNotListed';
      /**
       * Para el agente: está reservada y la web la sigue mostrando con la portada "Reservado". Va
       * la ficha para que informe el estado sin ofrecerla.
       */
      readonly reserved?: PropertyDetail;
    };

/** Ficha pública de una propiedad, por id o código (agente) o por slug (web). */
export class GetPropertyDetail {
  constructor(
    private readonly deps: {
      readonly properties: PropertySearchQuery;
      /** La web muestra también las reservadas; sin indicar, solo lo disponible (agente de IA). */
      readonly audience?: PublicAudience;
    },
  ) {}

  async execute(
    input: GetPropertyDetailInput,
    actor: Actor,
  ): Promise<Result<PropertyDetail, GetPropertyDetailError>> {
    if (!actor.can('properties:read')) return err({ type: 'Forbidden' });

    const parsed = GetPropertyDetailInputSchema.safeParse(input);
    if (!parsed.success) return err({ type: 'PropertyNotFound' });
    const record = await this.find(parsed.data);
    if (!record || isUnreleased(record)) return err({ type: 'PropertyNotFound' });

    const audience = this.deps.audience ?? 'offer';
    const detail = isListedFor(audience, record) ? toPropertyDetail(record) : undefined;
    if (detail) return ok(detail);
    const reserved =
      audience === 'offer' && record.status === 'reserved' && isListedOnWeb(record)
        ? toPropertyDetail(record)
        : undefined;
    return err({ type: 'PropertyNotListed', ...(reserved ? { reserved } : {}) });
  }

  private find(
    input: { readonly propertyId: string } | { readonly slug: string } | { readonly code: string },
  ) {
    if ('slug' in input) return this.deps.properties.findBySlug(input.slug);
    if ('code' in input) return this.findByCode(input.code);
    const id = parseId<'Property'>(input.propertyId);
    return id.isErr() ? Promise.resolve(undefined) : this.deps.properties.findById(id.value);
  }

  /**
   * "dep0001" es el mismo código que "DEP0001"; uno inválido no existe. Un espacio entre partes
   * ("NBU66090 AP7398662") puede ser el guion del código o sobrar ("DEP 0001"): se prueban los dos.
   */
  private async findByCode(raw: string) {
    const trimmed = raw.trim();
    const variants = [trimmed.replace(/\s+/g, '-'), trimmed.replace(/\s+/g, '')];
    for (const variant of new Set(variants)) {
      const code = cleanReferenceCode(variant);
      if (code === undefined) continue;
      const record = await this.deps.properties.findByCode(code);
      if (record) return record;
    }
    return undefined;
  }
}
