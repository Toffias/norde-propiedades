'use server';

import {
  PrepareBulkEmailInputSchema,
  SendListingsInputSchema,
  type PrepareBulkEmailInput,
  type PrepareBulkEmailOutput,
  type SendListingsInput,
} from '@norde/core/clients/contracts';
import { revalidatePath } from 'next/cache';

import { getContainer } from '../../container';
import { ACTION_OK, actionFailed, type ActionResult } from '../../lib/action-result';
import { messageForError } from '../../lib/errors';
import { requireSession } from '../../lib/session';
import { PREPARE_BULK_EMAIL_ERROR_MESSAGES, SEND_LISTINGS_ERROR_MESSAGES } from './messages';

// Pantalla Búsquedas (Comercial): envíos a los contactos que coinciden con los filtros.

const SEARCHES_PATH = '/busquedas';

/**
 * Registra un envío por contacto y devuelve el correo para abrir en el correo de la computadora
 * (contactos en copia oculta). No sale ningún email desde el servidor.
 */
export async function prepareBulkEmailAction(
  input: PrepareBulkEmailInput,
): Promise<ActionResult & { readonly draft?: PrepareBulkEmailOutput }> {
  const { actor } = await requireSession();
  const parsed = PrepareBulkEmailInputSchema.safeParse(input);
  if (!parsed.success) return actionFailed(PREPARE_BULK_EMAIL_ERROR_MESSAGES.InvalidInput);

  const result = await getContainer().clients.prepareBulkEmail.execute(parsed.data, actor);
  if (result.isErr()) {
    return actionFailed(messageForError(result.error, PREPARE_BULK_EMAIL_ERROR_MESSAGES));
  }
  revalidatePath(SEARCHES_PATH);
  return { ...ACTION_OK, draft: result.value };
}

/** El envío por WhatsApp a un contacto: registra el envío y devuelve el link `wa.me`. */
export async function sendListingsFromSearchAction(
  input: SendListingsInput,
): Promise<ActionResult & { readonly whatsappUrl?: string }> {
  const { actor } = await requireSession();
  const parsed = SendListingsInputSchema.safeParse(input);
  if (!parsed.success) return actionFailed(SEND_LISTINGS_ERROR_MESSAGES.InvalidInput);

  const result = await getContainer().clients.sendListings.execute(parsed.data, actor);
  if (result.isErr()) {
    return actionFailed(messageForError(result.error, SEND_LISTINGS_ERROR_MESSAGES));
  }
  revalidatePath(SEARCHES_PATH);
  const { whatsappUrl } = result.value;
  return whatsappUrl === undefined ? ACTION_OK : { ...ACTION_OK, whatsappUrl };
}
