import type { AwaitingListingStatus } from '@norde/core/portals';
import { z } from 'zod';

/**
 * Los campos del ítem que explican por qué un aviso no está activo: quién o qué lo pausó o cerró y
 * cuándo. Se piden junto con el estado para dejarlos en el log (sin datos personales).
 */
export const ITEM_STATE_ATTRIBUTES = [
  'id',
  'status',
  'sub_status',
  'tags',
  'listing_type_id',
  'date_created',
  'last_updated',
  'stop_time',
] as const;

export const ItemStateDetailsSchema = z
  .object({
    id: z.string(),
    status: z.string(),
    sub_status: z.array(z.string()).nullish(),
    tags: z.array(z.string()).nullish(),
    listing_type_id: z.string().nullish(),
    date_created: z.string().nullish(),
    last_updated: z.string().nullish(),
    stop_time: z.string().nullish(),
  })
  .loose();

type ItemStateDetails = z.infer<typeof ItemStateDetailsSchema>;

/** Lo que se loguea de un aviso que MercadoLibre no muestra: estado, motivos y fechas. */
export function itemStateDetails(item: ItemStateDetails) {
  return {
    externalId: item.id,
    status: item.status,
    subStatus: item.sub_status ?? [],
    tags: item.tags ?? [],
    listingType: item.listing_type_id ?? undefined,
    createdAt: item.date_created ?? undefined,
    lastUpdated: item.last_updated ?? undefined,
    stopTime: item.stop_time ?? undefined,
  };
}

/**
 * Mientras MercadoLibre descarga las fotos, el aviso queda pausado (o en revisión) y no se puede
 * activar a mano. La guía lo nombra de dos formas: se reconocen las dos (D-39).
 */
const PROCESSING_PICTURES: ReadonlySet<string> = new Set([
  'picture_download_pending',
  'picture_downloading_pending',
]);

/** Si el aviso espera que MercadoLibre termine de descargar sus fotos. */
export function downloadingPictures(subStatus: readonly string[] | null | undefined): boolean {
  return (subStatus ?? []).some((status) => PROCESSING_PICTURES.has(status));
}

/** `GET /moderations/last_moderation/{id}-ITM`: las moderaciones del aviso con sus textos. */
export const LastModerationSchema = z.array(
  z
    .object({
      wordings: z.array(z.object({ type: z.string(), value: z.string() }).loose()).nullish(),
    })
    .loose(),
);

/**
 * El motivo de una moderación y qué puede hacer la persona para resolverla (los textos `REASON` y
 * `REMEDY` de la última moderación, D-39): "MercadoLibre pausó el aviso: <motivo>. Qué hacer:
 * <acción>". Sin textos, que lo revise en la cuenta. Una baja definitiva solo trae el motivo.
 */
export function moderationMessage(what: string, lastModeration: unknown): string {
  const wordings =
    LastModerationSchema.safeParse(lastModeration).data?.flatMap((m) => m.wordings ?? []) ?? [];
  const text = (type: string) =>
    wordings
      .find((w) => w.type === type)
      ?.value.trim()
      .replace(/\.+$/, '');
  const reason = text('REASON');
  const remedy = text('REMEDY');
  if (reason === undefined) return `${what} por moderación. Revisalo en la cuenta de MercadoLibre.`;
  return remedy === undefined ? `${what}: ${reason}.` : `${what}: ${reason}. Qué hacer: ${remedy}.`;
}

export const PAYMENT_REQUIRED_REASON = 'MercadoLibre espera un pago para mostrar el aviso.';
export const PROCESSING_REASON =
  'MercadoLibre todavía está procesando el aviso (fotos o cupo). Se publica cuando termine.';

/**
 * Un aviso que ya existe en MercadoLibre pero todavía no se muestra: lo está procesando
 * (`not_yet_active`, o pausado o en revisión mientras descarga las fotos) o espera un pago. `undefined` si no es
 * ninguno de esos casos.
 */
export function awaitingStateOf(item: {
  readonly status?: string | null | undefined;
  readonly sub_status?: readonly string[] | null | undefined;
}): { readonly state: AwaitingListingStatus; readonly reason: string } | undefined {
  if (item.status === 'payment_required') {
    return { state: 'payment_required', reason: PAYMENT_REQUIRED_REASON };
  }
  if (item.status === 'not_yet_active') return { state: 'processing', reason: PROCESSING_REASON };
  if (
    (item.status === 'paused' || item.status === 'under_review') &&
    downloadingPictures(item.sub_status)
  ) {
    return { state: 'processing', reason: PROCESSING_REASON };
  }
  return undefined;
}
