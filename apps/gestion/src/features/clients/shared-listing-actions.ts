'use server';

import {
  ComposeWhatsappMessageInputSchema,
  RevokeSharedListingInputSchema,
  type ComposeWhatsappMessageInput,
  SendListingsInputSchema,
  type RevokeSharedListingInput,
  type SendListingsInput,
} from '@norde/core/clients/contracts';
import { revalidatePath } from 'next/cache';

import { getContainer } from '../../container';
import { ACTION_OK, actionFailed, type ActionResult } from '../../lib/action-result';
import { messageForError } from '../../lib/errors';
import { requireSession } from '../../lib/session';
import {
  COMPOSE_WHATSAPP_ERROR_MESSAGES,
  REVOKE_SHARED_LISTING_ERROR_MESSAGES,
  SEND_LISTINGS_ERROR_MESSAGES,
} from './messages';

// Envíos de propiedades a un contacto por email o WhatsApp (#104).

function contactPath(clientId: string): string {
  return `/contactos/${clientId}`;
}

export async function sendListingsAction(
  input: SendListingsInput,
): Promise<ActionResult & { readonly whatsappUrl?: string }> {
  const { actor } = await requireSession();
  const parsed = SendListingsInputSchema.safeParse(input);
  if (!parsed.success) return actionFailed(SEND_LISTINGS_ERROR_MESSAGES.InvalidInput);

  const result = await getContainer().clients.sendListings.execute(parsed.data, actor);
  if (result.isErr()) {
    return actionFailed(messageForError(result.error, SEND_LISTINGS_ERROR_MESSAGES));
  }
  revalidatePath(contactPath(parsed.data.clientId));
  const { whatsappUrl } = result.value;
  return whatsappUrl === undefined ? ACTION_OK : { ...ACTION_OK, whatsappUrl };
}

export async function revokeSharedListingAction(
  input: RevokeSharedListingInput,
): Promise<ActionResult> {
  const { actor } = await requireSession();
  const parsed = RevokeSharedListingInputSchema.safeParse(input);
  if (!parsed.success) return actionFailed(REVOKE_SHARED_LISTING_ERROR_MESSAGES.InvalidInput);

  const result = await getContainer().clients.revokeSharedListing.execute(parsed.data, actor);
  if (result.isErr()) {
    return actionFailed(messageForError(result.error, REVOKE_SHARED_LISTING_ERROR_MESSAGES));
  }
  revalidatePath(contactPath(parsed.data.clientId));
  return ACTION_OK;
}

/**
 * El link que abre WhatsApp (escritorio o web) con el mensaje armado: texto con las variables
 * completas y links a la ficha pública de las propiedades. No guarda nada.
 */
export async function composeWhatsappMessageAction(
  input: ComposeWhatsappMessageInput,
): Promise<ActionResult & { readonly url?: string }> {
  const { actor } = await requireSession();
  const parsed = ComposeWhatsappMessageInputSchema.safeParse(input);
  if (!parsed.success) return actionFailed(COMPOSE_WHATSAPP_ERROR_MESSAGES.InvalidInput);

  const result = await getContainer().clients.composeWhatsappMessage.execute(parsed.data, actor);
  if (result.isErr()) {
    return actionFailed(messageForError(result.error, COMPOSE_WHATSAPP_ERROR_MESSAGES));
  }
  return { ...ACTION_OK, url: result.value.url };
}
