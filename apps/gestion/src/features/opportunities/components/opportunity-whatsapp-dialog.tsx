'use client';

import {
  MAX_SEND_MESSAGE_LENGTH,
  MAX_WHATSAPP_PROPERTY_COUNT,
  WHATSAPP_APP_LABELS,
  WHATSAPP_APP_VALUES,
  type OpportunityPipelineRow,
  type OpportunityStageRow,
  type WhatsappAppValue,
} from '@norde/core/clients/contracts';
import { Button } from '@norde/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@norde/ui/components/dialog';
import { Label } from '@norde/ui/components/label';
import { PagedCombobox, type ComboboxOption } from '@norde/ui/components/paged-combobox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@norde/ui/components/select';
import { toast } from '@norde/ui/components/sonner';
import { SkeletonImg } from '@norde/ui/components/image-skeleton';
import { Textarea } from '@norde/ui/components/textarea';
import { WhatsAppIcon } from '@norde/ui/components/whatsapp-icon';
import { cn } from '@norde/ui/lib/utils';
import { HouseIcon, Loader2Icon, XIcon } from 'lucide-react';
import { useId, useState, useTransition } from 'react';

import { UNEXPECTED_ERROR_MESSAGE } from '../../../lib/errors';
import { clientName, formatPhone } from '../../clients/client-format';
import { composeWhatsappMessageAction } from '../../clients/shared-listing-actions';
import { loadPropertyOptionsWithCover } from '../../properties/actions';
import { loadQuickReplyAction, loadQuickReplyOptions } from '../../quick-replies/actions';
import { FormAlert } from '../../shared/components/form-alert';
import { changeOpportunityStageAction } from '../pipeline-actions';

import { ColorDot } from './catalog-pieces';

const KEEP_STAGE = 'keep';
const LAST_APP_KEY = 'norde:whatsapp-app';

/** La última forma de abrir WhatsApp que eligió este navegador; si no hay, la de escritorio. */
function rememberedApp(): WhatsappAppValue {
  try {
    const stored = window.localStorage.getItem(LAST_APP_KEY);
    return WHATSAPP_APP_VALUES.find((app) => app === stored) ?? 'desktop';
  } catch {
    // Sin acceso al almacenamiento (modo privado): escritorio.
    return 'desktop';
  }
}

function rememberApp(app: WhatsappAppValue): void {
  try {
    window.localStorage.setItem(LAST_APP_KEY, app);
  } catch {
    // Sin acceso al almacenamiento: la próxima vez se elige de nuevo.
  }
}

/**
 * Escribirle por WhatsApp desde una oportunidad: el mensaje (a mano o desde una respuesta rápida),
 * links a la ficha pública de las propiedades y, opcional, a qué estado pasa después. Abre WhatsApp
 * de escritorio o WhatsApp Web con el mensaje escrito; el asesor lo envía desde ahí.
 */
export function OpportunityWhatsappDialog({
  row,
  stages,
  open,
  onOpenChange,
}: {
  /** Se monta al abrir: cada apertura arranca de cero. */
  readonly row: OpportunityPipelineRow;
  readonly stages: readonly OpportunityStageRow[];
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const name = clientName(row.client.name);
  const [message, setMessage] = useState('');
  const [quickReply, setQuickReply] = useState<ComboboxOption | null>(null);
  const [properties, setProperties] = useState<readonly ComboboxOption[]>([]);
  const [app, setApp] = useState<WhatsappAppValue>(rememberedApp);
  // Los estados a los que puede pasar sin cerrarla (lo decidió el dominio), en el orden del pipeline.
  const nextStages = row.can.update
    ? stages.filter((stage) => stage.id !== row.stageId && row.can.moveTo.includes(stage.id))
    : [];
  // Escribirle suele ser contactarlo: arranca en "Contactado" si puede pasar ahí.
  const [stageId, setStageId] = useState(
    () => nextStages.find((stage) => stage.category === 'contacted')?.id ?? KEEP_STAGE,
  );
  const [error, setError] = useState<string | undefined>();
  const [loadingReply, startLoadingReply] = useTransition();
  const [pending, startTransition] = useTransition();

  const full = properties.length >= MAX_WHATSAPP_PROPERTY_COUNT;
  const empty = message.trim() === '' && properties.length === 0;

  /** Vuelca la respuesta rápida en el mensaje; se puede ajustar después. */
  function chooseQuickReply(option: ComboboxOption | null) {
    setQuickReply(option);
    if (option === null) return;
    startLoadingReply(async () => {
      setError(undefined);
      try {
        const loaded = await loadQuickReplyAction({ quickReplyId: option.value });
        if (!loaded.ok) {
          setError(loaded.message);
          return;
        }
        setMessage(loaded.value.body);
      } catch {
        setError(UNEXPECTED_ERROR_MESSAGE);
      }
    });
  }

  function addProperty(option: ComboboxOption | null) {
    if (option === null || full) return;
    setProperties((current) =>
      current.some((p) => p.value === option.value) ? current : [...current, option],
    );
  }

  function chooseApp(next: WhatsappAppValue) {
    setApp(next);
    rememberApp(next);
  }

  function send() {
    // WhatsApp Web va en otra pestaña: se abre antes de esperar al servidor, si no el navegador la
    // bloquea. La app de escritorio se abre con su protocolo, sin pestaña.
    const webTab = app === 'web' ? window.open('', '_blank') : null;
    startTransition(async () => {
      setError(undefined);
      try {
        const composed = await composeWhatsappMessageAction({
          clientId: row.client.id,
          ...(row.client.phone === undefined ? {} : { phone: row.client.phone }),
          message,
          propertyIds: properties.map((p) => p.value),
          app,
        });
        if (!composed.ok || composed.url === undefined) {
          webTab?.close();
          setError(composed.ok ? UNEXPECTED_ERROR_MESSAGE : composed.message);
          return;
        }
        if (app === 'desktop') {
          window.location.href = composed.url;
        } else if (webTab) {
          webTab.opener = null;
          webTab.location.href = composed.url;
        } else {
          window.open(composed.url, '_blank', 'noopener,noreferrer');
        }
      } catch {
        webTab?.close();
        setError(UNEXPECTED_ERROR_MESSAGE);
        return;
      }

      if (stageId !== KEEP_STAGE) {
        try {
          const moved = await changeOpportunityStageAction({ opportunityId: row.id, stageId });
          if (!moved.ok) {
            toast.error(`Se abrió WhatsApp, pero no se cambió el estado: ${moved.message}`);
            onOpenChange(false);
            return;
          }
        } catch {
          toast.error(
            `Se abrió WhatsApp, pero no se cambió el estado. ${UNEXPECTED_ERROR_MESSAGE}`,
          );
          onOpenChange(false);
          return;
        }
      }
      toast.success('Se abrió WhatsApp con el mensaje. Envialo desde ahí.');
      onOpenChange(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col overflow-y-auto sm:max-w-3xl lg:max-w-5xl">
        <DialogHeader>
          {/* `icon` espera un ícono de lucide: el de WhatsApp es de marca, va con el mismo estilo. */}
          <DialogTitle className="flex items-center justify-center gap-2 sm:justify-start">
            <WhatsAppIcon className="size-5 shrink-0 text-foreground" />
            Enviar WhatsApp
          </DialogTitle>
          <DialogDescription>
            Se abre tu WhatsApp con el mensaje escrito para {name}
            {row.client.phone === undefined ? '' : ` (${formatPhone(row.client.phone)})`}. Lo
            revisás y lo enviás desde ahí.
          </DialogDescription>
        </DialogHeader>
        <FormAlert message={error} />
        <div className="grid gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-quick-reply`}>Respuesta rápida (opcional)</Label>
              <PagedCombobox
                id={`${id}-quick-reply`}
                value={quickReply}
                onChange={chooseQuickReply}
                loadPage={loadQuickReplyOptions}
                placeholder="Elegí una plantilla"
                searchPlaceholder="Buscar por nombre"
                emptyText="No hay respuestas rápidas activas."
                disabled={loadingReply}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-message`}>Mensaje</Label>
              <Textarea
                id={`${id}-message`}
                value={message}
                maxLength={MAX_SEND_MESSAGE_LENGTH}
                rows={12}
                className="min-h-56 md:min-h-72"
                autoFocus
                placeholder="Escribí un mensaje"
                onChange={(event) => {
                  setMessage(event.target.value);
                }}
              />
              <p className="text-xs text-muted-foreground">
                Las variables como [[primer_nombre_contacto]] se completan al abrir WhatsApp.
              </p>
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-property`}>Propiedades (opcional)</Label>
            <PagedCombobox
              id={`${id}-property`}
              value={null}
              onChange={addProperty}
              loadPage={loadPropertyOptionsWithCover}
              placeholder={full ? `Hasta ${MAX_WHATSAPP_PROPERTY_COUNT}` : 'Agregar propiedad'}
              searchPlaceholder="Buscar por código, título o dirección"
              emptyText="No hay propiedades que coincidan."
              disabled={full}
            />
            <p className="text-xs text-muted-foreground">
              Va el link a su ficha en el sitio, debajo del mensaje. Tienen que estar publicadas en
              la web.
            </p>
            {properties.length > 0 && (
              <ul className="flex flex-col gap-1.5" aria-label="Propiedades agregadas">
                {properties.map((property) => (
                  <li
                    key={property.value}
                    className="flex items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-sm"
                  >
                    {property.image === undefined ? (
                      <span className="flex h-9 w-12 shrink-0 items-center justify-center rounded bg-muted">
                        <HouseIcon className="h-4 w-4 text-muted-foreground" aria-hidden />
                      </span>
                    ) : (
                      <SkeletonImg
                        src={property.image}
                        alt=""
                        className="h-9 w-12 shrink-0 rounded bg-muted object-cover"
                      />
                    )}
                    <span className="min-w-0 flex-1 truncate" title={property.label}>
                      {property.label}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Sacar ${property.label}`}
                      onClick={() => {
                        setProperties((current) =>
                          current.filter((p) => p.value !== property.value),
                        );
                      }}
                    >
                      <XIcon className="h-4 w-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <fieldset className="flex flex-col gap-2 rounded-md bg-muted/50 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
          <legend className="sr-only">Enviar por</legend>
          <span aria-hidden className="text-sm font-medium">
            Enviar por
          </span>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {WHATSAPP_APP_VALUES.map((value) => (
              <label
                key={value}
                htmlFor={`${id}-app-${value}`}
                className="flex cursor-pointer items-center gap-2 text-sm"
              >
                <input
                  id={`${id}-app-${value}`}
                  type="radio"
                  name={`${id}-app`}
                  checked={app === value}
                  onChange={() => {
                    chooseApp(value);
                  }}
                  className="accent-foreground"
                />
                {WHATSAPP_APP_LABELS[value]}
              </label>
            ))}
          </div>
        </fieldset>
        {nextStages.length > 0 && (
          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
            <Label htmlFor={`${id}-stage`} className="shrink-0">
              Luego de enviarlo, cambiar estado a
            </Label>
            <Select value={stageId} onValueChange={setStageId}>
              <SelectTrigger id={`${id}-stage`} className="w-full sm:flex-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={KEEP_STAGE}>No cambiar</SelectItem>
                {nextStages.map((stage) => (
                  <SelectItem key={stage.id} value={stage.id}>
                    <span className="flex items-center gap-2">
                      <ColorDot color={stage.color} />
                      {stage.name}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              onOpenChange(false);
            }}
            disabled={pending}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={send}
            disabled={pending || loadingReply || empty}
            className={cn(pending && 'cursor-wait')}
          >
            {pending ? <Loader2Icon className="animate-spin" /> : <WhatsAppIcon />}
            Abrir WhatsApp
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
