'use client';

import {
  MAX_SEND_MESSAGE_LENGTH,
  MAX_SEND_SUBJECT_LENGTH,
  SHARED_LISTING_LIFETIME_DAY_COUNT,
  type SearchMatchContactRow,
} from '@norde/core/clients/contracts';
import type { PanelPropertyRow } from '@norde/core/properties/contracts';
import { Button } from '@norde/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@norde/ui/components/dialog';
import { Input } from '@norde/ui/components/input';
import { Label } from '@norde/ui/components/label';
import { PagedCombobox, type ComboboxOption } from '@norde/ui/components/paged-combobox';
import { toast } from '@norde/ui/components/sonner';
import { Textarea } from '@norde/ui/components/textarea';
import { WhatsAppIcon } from '@norde/ui/components/whatsapp-icon';
import { CheckIcon, Loader2Icon, MailIcon } from 'lucide-react';
import { useId, useState, useTransition } from 'react';

import { runAction } from '../../../lib/action-result';
import { UNEXPECTED_ERROR_MESSAGE } from '../../../lib/errors';
import { loadQuickReplyAction, loadQuickReplyOptions } from '../../quick-replies/actions';
import { FormAlert } from '../../shared/components/form-alert';
import { clientName } from '../client-format';
import { prepareBulkEmailAction, sendListingsFromSearchAction } from '../search-match-actions';
import { mailtoHref } from '../search-match-format';

const DEFAULT_MESSAGE = '¡Hola! Te comparto unas propiedades que pueden interesarte.';

/** Mensaje y asunto, con la respuesta rápida elegida volcada en los dos (se pueden ajustar). */
function useMessageDraft(onError: (message: string | undefined) => void) {
  const [message, setMessage] = useState(DEFAULT_MESSAGE);
  const [subject, setSubject] = useState('');
  const [quickReply, setQuickReply] = useState<ComboboxOption | null>(null);
  const [loadingReply, startLoadingReply] = useTransition();

  function chooseQuickReply(option: ComboboxOption | null) {
    setQuickReply(option);
    if (option === null) return;
    startLoadingReply(async () => {
      onError(undefined);
      try {
        const loaded = await loadQuickReplyAction({ quickReplyId: option.value });
        if (!loaded.ok) {
          onError(loaded.message);
          return;
        }
        setMessage(loaded.value.body);
        setSubject(loaded.value.subject ?? '');
      } catch {
        onError(UNEXPECTED_ERROR_MESSAGE);
      }
    });
  }

  return {
    message,
    setMessage,
    subject,
    setSubject,
    quickReply,
    chooseQuickReply,
    loadingReply,
  };
}

type MessageDraft = ReturnType<typeof useMessageDraft>;

function QuickReplyField({ id, draft }: { readonly id: string; readonly draft: MessageDraft }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`${id}-quick-reply`}>Respuesta rápida (opcional)</Label>
      <PagedCombobox
        id={`${id}-quick-reply`}
        value={draft.quickReply}
        onChange={draft.chooseQuickReply}
        loadPage={loadQuickReplyOptions}
        placeholder="Elegí una plantilla"
        searchPlaceholder="Buscar por nombre"
        emptyText="No hay respuestas rápidas activas."
        disabled={draft.loadingReply}
      />
    </div>
  );
}

function MessageField({
  id,
  draft,
  hint,
}: {
  readonly id: string;
  readonly draft: MessageDraft;
  readonly hint: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`${id}-message`}>Mensaje</Label>
      <Textarea
        id={`${id}-message`}
        value={draft.message}
        maxLength={MAX_SEND_MESSAGE_LENGTH}
        rows={6}
        className="min-h-36"
        onChange={(event) => {
          draft.setMessage(event.target.value);
        }}
      />
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

/** Las propiedades que van en el mensaje, con su código y título. */
function PropertyList({ properties }: { readonly properties: readonly PanelPropertyRow[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-sm font-medium">
        {properties.length === 1 ? '1 propiedad' : `${String(properties.length)} propiedades`}
      </p>
      <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto rounded-md border border-border bg-muted/30 p-2 text-sm">
        {properties.map((property) => (
          <li key={property.id} className="flex min-w-0 gap-2">
            <span className="shrink-0 font-medium tabular-nums">{property.code}</span>
            <span className="truncate text-muted-foreground">{property.portalTitle}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Contactos a los que no se les puede escribir desde acá (propietarios enmascarados). */
function writable(contact: SearchMatchContactRow): boolean {
  return !contact.contactMasked;
}

/**
 * Email a varios contactos desde el correo de la computadora: registra un envío por contacto y abre
 * el correo con los contactos en copia oculta, el mensaje y el link a la ficha de cada propiedad.
 */
export function BulkEmailDialog({
  contacts,
  properties,
  open,
  onOpenChange,
  onSent,
}: {
  readonly contacts: readonly SearchMatchContactRow[];
  readonly properties: readonly PanelPropertyRow[];
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSent: () => void;
}) {
  const id = useId();
  const [error, setError] = useState<string | undefined>();
  const draft = useMessageDraft(setError);
  const [pending, startTransition] = useTransition();
  const reachable = contacts.filter((contact) => contact.hasEmail && writable(contact));
  const unreachable = contacts.length - reachable.length;

  function close() {
    setError(undefined);
    onOpenChange(false);
  }

  function send() {
    startTransition(async () => {
      setError(undefined);
      let href: string | undefined;
      let skipped = 0;
      const failure = await runAction(async () => {
        const result = await prepareBulkEmailAction({
          clientIds: reachable.map((contact) => contact.id),
          propertyIds: properties.map((property) => property.id),
          ...(draft.message.trim() === '' ? {} : { message: draft.message }),
          ...(draft.subject.trim() === '' ? {} : { subject: draft.subject }),
        });
        if (result.draft !== undefined) {
          href = mailtoHref(result.draft);
          skipped = result.draft.skippedCount;
        }
        return result;
      });
      if (failure !== undefined || href === undefined) {
        setError(failure ?? UNEXPECTED_ERROR_MESSAGE);
        return;
      }
      // Abre la aplicación de correo de la computadora: no cambia de página.
      window.location.href = href;
      toast.success(
        skipped === 0
          ? 'Se abrió tu correo con el mensaje. Envialo desde ahí.'
          : `Se abrió tu correo con el mensaje. ${String(skipped)} contacto(s) quedaron afuera.`,
      );
      onSent();
      close();
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle icon={MailIcon}>Enviar por email</DialogTitle>
          <DialogDescription>
            Se abre tu correo con los contactos en copia oculta y el link a la ficha de cada
            propiedad en la web. Queda registrado como un envío en cada contacto.
          </DialogDescription>
        </DialogHeader>
        <FormAlert message={error} />
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-1">
            <p className="text-sm font-medium">
              Para (CCO):{' '}
              {reachable.length === 1 ? '1 contacto' : `${String(reachable.length)} contactos`}
            </p>
            {unreachable > 0 && (
              <p className="text-xs text-muted-foreground">
                {unreachable === 1
                  ? '1 contacto no tiene email o no le podés escribir desde acá: queda afuera.'
                  : `${String(unreachable)} contactos no tienen email o no les podés escribir desde acá: quedan afuera.`}
              </p>
            )}
          </div>
          <PropertyList properties={properties} />
          <QuickReplyField id={id} draft={draft} />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-subject`}>Asunto (opcional)</Label>
            <Input
              id={`${id}-subject`}
              value={draft.subject}
              maxLength={MAX_SEND_SUBJECT_LENGTH}
              placeholder="Sin asunto, va uno con el nombre de la empresa"
              onChange={(event) => {
                draft.setSubject(event.target.value);
              }}
            />
          </div>
          <MessageField
            id={id}
            draft={draft}
            hint="Va arriba de las propiedades, con tu nombre como firma. Como el correo es para varios, las variables del contacto ([[nombre_contacto]]) quedan vacías."
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={close} disabled={pending}>
            Cancelar
          </Button>
          <Button onClick={send} disabled={pending || draft.loadingReply || reachable.length === 0}>
            {pending ? <Loader2Icon className="animate-spin" /> : <MailIcon />}
            Abrir mi correo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * WhatsApp a varios contactos: el mensaje se arma una vez y se abre un chat por contacto (el
 * navegador no deja abrir varios de un clic). Cada uno lleva su link de envío y queda registrado.
 */
export function BulkWhatsappDialog({
  contacts,
  properties,
  open,
  onOpenChange,
}: {
  readonly contacts: readonly SearchMatchContactRow[];
  readonly properties: readonly PanelPropertyRow[];
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const [error, setError] = useState<string | undefined>();
  const draft = useMessageDraft(setError);
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const [sending, setSending] = useState<string | undefined>();
  const [, startTransition] = useTransition();

  function close() {
    setError(undefined);
    setSent(new Set());
    onOpenChange(false);
  }

  function openChat(contact: SearchMatchContactRow) {
    // Se abre la pestaña antes de esperar al servidor: si no, el navegador la bloquea.
    const whatsappTab = window.open('', '_blank');
    setSending(contact.id);
    startTransition(async () => {
      setError(undefined);
      let whatsappUrl: string | undefined;
      const failure = await runAction(async () => {
        const result = await sendListingsFromSearchAction({
          clientId: contact.id,
          propertyIds: properties.map((property) => property.id),
          channel: 'whatsapp',
          ...(draft.message.trim() === '' ? {} : { message: draft.message }),
        });
        whatsappUrl = result.whatsappUrl;
        return result;
      });
      setSending(undefined);
      if (failure !== undefined || whatsappUrl === undefined) {
        whatsappTab?.close();
        setError(`${clientName(contact.name)}: ${failure ?? UNEXPECTED_ERROR_MESSAGE}`);
        return;
      }
      if (whatsappTab) {
        whatsappTab.opener = null;
        whatsappTab.location.href = whatsappUrl;
      } else {
        window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
      }
      setSent((current) => new Set([...current, contact.id]));
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center justify-center gap-2 sm:justify-start">
            <WhatsAppIcon className="size-5 shrink-0 text-foreground" />
            Enviar por WhatsApp
          </DialogTitle>
          <DialogDescription>
            Abrí el chat de cada contacto y mandá el mensaje desde tu WhatsApp. Le llega un link
            para ver las propiedades y marcar cuáles le gustan (vence a los{' '}
            {SHARED_LISTING_LIFETIME_DAY_COUNT} días).
          </DialogDescription>
        </DialogHeader>
        <FormAlert message={error} />
        <div className="flex min-w-0 flex-col gap-4">
          <PropertyList properties={properties} />
          <QuickReplyField id={id} draft={draft} />
          <MessageField
            id={id}
            draft={draft}
            hint="El link se agrega al final. Las variables como [[primer_nombre_contacto]] se completan para cada contacto."
          />
          <div className="flex flex-col gap-1.5">
            <p className="text-sm font-medium">
              {contacts.length === 1 ? '1 contacto' : `${String(contacts.length)} contactos`}
            </p>
            <ul className="flex max-h-72 flex-col divide-y divide-border overflow-y-auto rounded-md border border-border">
              {contacts.map((contact) => {
                const done = sent.has(contact.id);
                const blocked = !contact.hasPhone || !writable(contact);
                return (
                  <li
                    key={contact.id}
                    className="flex items-center justify-between gap-3 px-3 py-2"
                  >
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate text-sm font-medium">
                        {clientName(contact.name)}
                      </span>
                      {blocked && (
                        <span className="text-xs text-muted-foreground">
                          {contact.hasPhone
                            ? 'No le podés escribir desde acá.'
                            : 'No tiene teléfono cargado.'}
                        </span>
                      )}
                    </div>
                    <Button
                      size="sm"
                      variant={done ? 'outline' : 'default'}
                      disabled={blocked || sending !== undefined || draft.loadingReply}
                      onClick={() => {
                        openChat(contact);
                      }}
                    >
                      {sending === contact.id ? (
                        <Loader2Icon className="animate-spin" />
                      ) : done ? (
                        <CheckIcon />
                      ) : (
                        <WhatsAppIcon />
                      )}
                      {done ? 'Abrir de nuevo' : 'Abrir WhatsApp'}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Listo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
