'use client';

import {
  ExternalLink,
  Lightbulb,
  Maximize2,
  Minimize2,
  MoonStar,
  RotateCcw,
  SendHorizontal,
  X,
} from 'lucide-react';
import { WhatsAppIcon } from '@norde/ui/components/whatsapp-icon';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

import { SkeletonImage } from '../layout/skeleton-image';
import { CHAT_MAX_CHARS, type ChatReply } from '../../lib/chat/chat-contract';
import { internalPath } from '../../lib/chat/markdown';
import { openPropertySlug } from '../../lib/chat/open-property';
import { resetChatSession, sendChatMessage } from '../../lib/chat/send-chat-message';
import {
  isTranscriptInactive,
  loadDraft,
  loadLastActivity,
  loadTranscript,
  saveDraft,
  saveLastActivity,
  saveTranscript,
  TRANSCRIPT_STORAGE_KEY,
  type ChatEntry,
} from '../../lib/chat/transcript';
import { routes } from '../../lib/seo/routes';
import { whatsappHref } from '../../lib/whatsapp';

import { ChatLauncherOrbit } from './chat-launcher-orbit';
import { ChatPropertyCard } from './chat-property-card';
import { ChatSparkIcon } from './chat-spark-icon';
import { ChatText } from './chat-text';

const WELCOME =
  '¡Hola! Soy el asistente virtual de Norde. Contame qué estás buscando: si querés comprar o alquilar, qué tipo de propiedad y en qué zona.';
/**
 * Mensajes de ejemplo para el primer mensaje: cada uno cuenta todo junto (operación, tipo, zona y
 * presupuesto), porque cada respuesta del agente tiene un costo (#265). Al tocarlos se cargan en el
 * campo para completarlos, no se envían.
 */
const EXAMPLES: readonly { readonly label: string; readonly text: string }[] = [
  {
    label: 'Quiero comprar',
    text: 'Quiero comprar un departamento de 2 ambientes en Liniers, hasta USD 110.000.',
  },
  {
    label: 'Quiero alquilar',
    text: 'Busco alquilar una casa de 3 ambientes en Ramos Mejía, hasta $ 850.000 por mes.',
  },
  {
    label: 'Quiero tasar',
    text: 'Quiero tasar mi PH de 3 ambientes en Mataderos para venderlo.',
  },
];
const FAILED = 'No pudimos enviar tu mensaje. Revisá tu conexión y probá de nuevo.';
/** Desde acá se muestra cuánto falta para el máximo de caracteres. */
const COUNTER_FROM = Math.floor(CHAT_MAX_CHARS * 0.8);
const MAX_CHARS_LABEL = CHAT_MAX_CHARS.toLocaleString('es-AR');
const BUSY_WHATSAPP_TEXT = 'Hola, vengo del chat de la web de Norde.';

const CHIP =
  'border-primary/40 text-primary hover:bg-primary/10 focus-visible:ring-ring/50 rounded-full border px-3 py-1.5 text-sm font-semibold transition-colors outline-none focus-visible:ring-[3px] disabled:opacity-50';
/** Lo que dura la transformación de burbuja a panel (y al revés). */
const MORPH_MS = 300;

/** Burbuja cerrada, panel abierto o panel volviendo a ser burbuja. */
type Phase = 'closed' | 'open' | 'closing';

// El mismo contenedor es la burbuja y el panel: se anima entre los dos tamaños. `overflow-clip`
// (no `hidden`): mientras crece, enfocar el campo de texto no puede desplazar su contenido.
const SHELL =
  'fixed z-(--z-float) [view-transition-name:site-float] overflow-clip transition-[right,bottom,width,height,border-radius,background-color,box-shadow,transform] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none';
// Radio en px (no `rounded-full`, que es enorme): así el borde se anima parejo hasta el panel.
const SHELL_CLOSED =
  'peer bg-primary right-4 bottom-4 size-14 rounded-[28px] shadow-lg hover:scale-105 sm:right-6 sm:bottom-6';
// Debajo de la burbuja, en su mismo lugar, y crece con ella al pasar el mouse.
const ORBIT =
  'fixed right-4 bottom-4 z-[calc(var(--z-float)-1)] [view-transition-name:site-float-orbit] transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] peer-hover:scale-105 animate-in fade-in sm:right-6 sm:bottom-6';
const SHELL_OPEN =
  'bg-card right-0 bottom-0 h-dvh w-full rounded-none sm:right-6 sm:bottom-6 sm:rounded-3xl sm:shadow-2xl';
// Las alturas dejan libre el encabezado del sitio.
const SHELL_COMPACT = 'sm:h-[min(640px,calc(100dvh-7rem))] sm:w-100';
const SHELL_EXPANDED = 'sm:h-[min(820px,calc(100dvh-7rem))] sm:w-[min(560px,calc(100vw-3rem))]';

const ICON_BUTTON =
  'text-primary hover:bg-primary/10 focus-visible:ring-ring/50 flex size-9 items-center justify-center rounded-full transition-colors outline-none focus-visible:ring-[3px] disabled:opacity-50';

function assistantEntry(reply: ChatReply): ChatEntry {
  return {
    id: crypto.randomUUID(),
    role: 'assistant',
    text: reply.text,
    language: reply.language,
    photoUrl: reply.photoUrl,
    cards: [...reply.cards],
    listingUrl: reply.listingUrl,
    listingOmits: [...reply.listingOmits],
    buttons: [...reply.buttons],
    error: false,
    busy: false,
  };
}

function errorEntry(message: string, busy = false): ChatEntry {
  return {
    id: crypto.randomUUID(),
    role: 'assistant',
    text: message,
    language: 'es',
    photoUrl: null,
    cards: [],
    listingUrl: null,
    listingOmits: [],
    buttons: [],
    error: true,
    busy,
  };
}

function isMobile(): boolean {
  return window.matchMedia('(max-width: 639px)').matches;
}

function TypingIndicator() {
  return (
    <div className="bg-muted flex w-fit items-center gap-1 rounded-2xl rounded-bl-md px-4 py-3">
      <span className="sr-only">El asistente está escribiendo</span>
      {['[animation-delay:-0.3s]', '[animation-delay:-0.15s]', ''].map((delay) => (
        <span
          key={delay}
          aria-hidden
          className={`bg-muted-foreground/60 size-1.5 animate-bounce rounded-full ${delay}`}
        />
      ))}
    </div>
  );
}

function hasCards(entries: readonly ChatEntry[]): boolean {
  return entries.some((entry) => entry.cards.length > 0);
}

/**
 * Burbuja flotante del chat con el agente de IA, en todas las páginas (ADR 0037). Al abrirse, la
 * burbuja se transforma en el panel en su mismo lugar, y al cerrarse vuelve a ser burbuja. En
 * mobile el panel ocupa la pantalla; en desktop se agranda solo cuando el agente muestra
 * propiedades, y el visitante puede achicarlo o agrandarlo desde el encabezado.
 */
export function ChatWidget({
  siteUrl,
  idleResetMs,
}: {
  readonly siteUrl: string;
  /** Pasado este tiempo sin mensajes, el agente olvida la charla y se ofrece empezar otra. */
  readonly idleResetMs: number;
}) {
  const [phase, setPhase] = useState<Phase>('closed');
  const pathname = usePathname();
  const [expanded, setExpanded] = useState(false);
  /** El visitante eligió el tamaño: el chat deja de agrandarse solo. */
  const [sizeChosen, setSizeChosen] = useState(false);
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState(false);
  /** El agente ya no recuerda la charla guardada: se muestra el aviso y no se puede escribir. */
  const [inactive, setInactive] = useState(false);
  const panelId = useId();
  const launcherRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Al volver a ser burbuja después de cerrar, el foco vuelve a ella. */
  const focusLauncher = useRef(false);
  const open = phase === 'open';

  useEffect(
    () => () => {
      clearTimeout(closeTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (phase !== 'closed' || !focusLauncher.current) return;
    focusLauncher.current = false;
    launcherRef.current?.focus({ preventScroll: true });
  }, [phase]);

  useEffect(() => {
    if (loaded) saveTranscript(entries);
  }, [entries, loaded]);

  // Las pestañas del mismo navegador comparten la charla: si otra la cambia o empieza una nueva,
  // esta muestra lo mismo en lugar de quedarse con una conversación que ya no es la del agente.
  useEffect(() => {
    if (!loaded) return;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== TRANSCRIPT_STORAGE_KEY && event.key !== null) return;
      const current = loadTranscript();
      setEntries(current);
      if (current.length === 0) setInactive(false);
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
    };
  }, [loaded]);

  useEffect(() => {
    // Se mueve solo la lista: `scrollIntoView` también desplazaría la página de atrás.
    const log = logRef.current;
    if (open && log) log.scrollTop = log.scrollHeight;
  }, [open, entries, pending]);

  useEffect(() => {
    if (open) inputRef.current?.focus({ preventScroll: true });
  }, [open]);

  const isStale = (current: readonly ChatEntry[]) =>
    isTranscriptInactive({
      entries: current,
      lastActivityAt: loadLastActivity(),
      idleResetMs,
    });

  // Lo ya conversado se lee al abrir por primera vez: no existe en el servidor ni en el HTML.
  const openPanel = () => {
    clearTimeout(closeTimer.current);
    const current = loaded ? entries : loadTranscript();
    if (!loaded) {
      setEntries(current);
      setDraft(loadDraft());
      setLoaded(true);
      if (!sizeChosen && hasCards(current)) setExpanded(true);
    }
    // La pestaña pudo quedar abierta más que el período de inactividad: se revisa en cada apertura.
    if (isStale(current)) setInactive(true);
    setPhase('open');
  };

  // El contenido se desvanece mientras el panel se encoge; al terminar, vuelve la burbuja.
  const close = () => {
    if (phase !== 'open') return;
    setPhase('closing');
    closeTimer.current = setTimeout(() => {
      focusLauncher.current = true;
      setPhase('closed');
    }, MORPH_MS);
  };

  const toggleSize = () => {
    setExpanded((current) => !current);
    setSizeChosen(true);
  };

  const send = async (text: string) => {
    const trimmed = text.trim().slice(0, CHAT_MAX_CHARS);
    if (!trimmed || pending || inactive) return;
    if (isStale(entries)) {
      setInactive(true);
      return;
    }
    saveLastActivity();
    const messageId = crypto.randomUUID();
    setEntries((current) => [
      ...current,
      {
        id: messageId,
        role: 'visitor',
        text: trimmed,
        language: 'es',
        photoUrl: null,
        cards: [],
        listingUrl: null,
        listingOmits: [],
        buttons: [],
        error: false,
        busy: false,
      },
    ]);
    setDraft('');
    saveDraft('');
    setPending(true);
    try {
      const propertySlug = openPropertySlug(pathname);
      const result = await sendChatMessage({
        messageId,
        text: trimmed,
        ...(propertySlug && { propertySlug }),
      });
      if (result.status === 'error') {
        setEntries((current) => [...current, errorEntry(result.message, result.busy === true)]);
        restoreDraft(trimmed);
      } else if (result.reply) {
        const reply = result.reply;
        saveLastActivity();
        setEntries((current) => [...current, assistantEntry(reply)]);
        // Con propiedades para mirar, el panel se agranda (salvo que el visitante lo haya achicado).
        if (reply.cards.length > 0 && !sizeChosen) setExpanded(true);
      }
    } catch {
      // La Server Action no llegó al servidor (red caída, deploy en curso).
      setEntries((current) => [...current, errorEntry(FAILED)]);
      restoreDraft(trimmed);
    } finally {
      setPending(false);
      inputRef.current?.focus({ preventScroll: true });
    }
  };

  /** Un mensaje que no se respondió vuelve al campo: el visitante decide si lo reintenta. */
  const restoreDraft = (text: string) => {
    setDraft((current) => {
      if (current !== '') return current;
      saveDraft(text);
      return text;
    });
  };

  const changeDraft = (text: string) => {
    setDraft(text);
    saveDraft(text);
  };

  /** El ejemplo queda en el campo, con el cursor al final, para cambiar zona y presupuesto. */
  const pickExample = (text: string) => {
    changeDraft(text);
    const input = inputRef.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    requestAnimationFrame(() => {
      input.setSelectionRange(text.length, text.length);
    });
  };

  const restart = async () => {
    setEntries([]);
    changeDraft('');
    setInactive(false);
    saveLastActivity(null);
    setExpanded(false);
    setSizeChosen(false);
    await resetChatSession();
    inputRef.current?.focus({ preventScroll: true });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send(draft);
    }
  };

  // En mobile el panel tapa la página: al ir a una ficha desde el chat, se cierra.
  const onInternalNavigation = () => {
    if (isMobile()) close();
  };

  const last = entries.at(-1);
  const firstMessage = !inactive && entries.length === 0;
  const quickReplies =
    !inactive && last?.role === 'assistant' && !last.error
      ? last.buttons.map((button) => button.title)
      : [];

  return (
    <>
      <div
        // Al cerrar, el contenedor vuelve a tamaño de burbuja mientras el contenido se desvanece.
        className={`${SHELL} ${
          open ? `${SHELL_OPEN} ${expanded ? SHELL_EXPANDED : SHELL_COMPACT}` : SHELL_CLOSED
        }`}
      >
        {phase === 'closed' ? (
          <button
            ref={launcherRef}
            type="button"
            onClick={openPanel}
            aria-expanded={false}
            aria-label="Abrir el chat con el asistente de Norde"
            className="text-primary-foreground focus-visible:ring-ring/50 animate-in fade-in absolute inset-0 flex items-center justify-center rounded-[28px] duration-200 outline-none focus-visible:ring-[3px]"
          >
            <ChatSparkIcon className="size-7" />
          </button>
        ) : (
          <section
            id={panelId}
            role="dialog"
            aria-label="Chat con el asistente de Norde"
            onKeyDown={(event) => {
              if (event.key === 'Escape') close();
            }}
            className={`text-card-foreground absolute inset-0 flex min-w-72 flex-col ${
              phase === 'closing'
                ? 'animate-out fade-out fill-mode-forwards duration-150'
                : 'animate-in fade-in fill-mode-backwards delay-150 duration-200'
            }`}
          >
            {/* Blanco con una franja roja: así no se funde con los mensajes del visitante, que son rojos. */}
            <header className="bg-card border-t-primary flex items-center gap-3 border-t-4 border-b px-4 py-3">
              <span className="bg-primary/10 text-primary border-primary/20 flex size-10 shrink-0 items-center justify-center rounded-full border">
                <ChatSparkIcon className="size-5.5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate leading-tight font-bold">Asistente de Norde</p>
                <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
                  <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-emerald-500" />
                  En línea
                </p>
              </div>
              <button
                type="button"
                onClick={toggleSize}
                aria-label={expanded ? 'Achicar el chat' : 'Agrandar el chat'}
                title={expanded ? 'Achicar' : 'Agrandar'}
                className={`${ICON_BUTTON} max-sm:hidden`}
              >
                {expanded ? (
                  <Minimize2 aria-hidden className="size-4.5" />
                ) : (
                  <Maximize2 aria-hidden className="size-4.5" />
                )}
              </button>
              {entries.length > 0 && (
                <button
                  type="button"
                  onClick={() => void restart()}
                  disabled={pending}
                  aria-label="Empezar una conversación nueva"
                  title="Conversación nueva"
                  className={ICON_BUTTON}
                >
                  <RotateCcw aria-hidden className="size-4.5" />
                </button>
              )}
              <button
                type="button"
                onClick={close}
                aria-label="Cerrar el chat"
                className={ICON_BUTTON}
              >
                <X aria-hidden className="size-5" />
              </button>
            </header>

            <div
              ref={logRef}
              role="log"
              aria-live="polite"
              aria-busy={pending}
              className="bg-background flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4 text-sm leading-relaxed"
            >
              <div className="bg-muted max-w-[85%] rounded-2xl rounded-bl-md px-3.5 py-2.5">
                {WELCOME}
              </div>
              {firstMessage && <FirstMessageTips onPick={pickExample} />}
              <div className={inactive ? 'space-y-3 opacity-55' : 'contents'}>
                {entries.map((entry) =>
                  entry.role === 'visitor' ? (
                    <div
                      key={entry.id}
                      className="bg-primary text-primary-foreground ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md px-3.5 py-2.5 break-words whitespace-pre-wrap"
                    >
                      {entry.text}
                    </div>
                  ) : (
                    <div key={entry.id} className="space-y-2">
                      <div
                        className={`max-w-[85%] space-y-2 rounded-2xl rounded-bl-md px-3.5 py-2.5 ${
                          entry.error ? 'bg-destructive/10 text-destructive' : 'bg-muted'
                        }`}
                      >
                        {entry.photoUrl && <ChatPhoto url={entry.photoUrl} siteUrl={siteUrl} />}
                        <ChatText
                          text={entry.text}
                          siteUrl={siteUrl}
                          onInternalNavigation={onInternalNavigation}
                        />
                      </div>
                      {entry.busy && <BusyActions onInternalNavigation={onInternalNavigation} />}
                      {entry.cards.length > 0 && (
                        <ul
                          aria-label={
                            entry.language === 'en'
                              ? 'Suggested properties'
                              : 'Propiedades sugeridas'
                          }
                          className="space-y-2"
                        >
                          {entry.cards.map((card) => (
                            <li key={card.id}>
                              <ChatPropertyCard
                                card={card}
                                siteUrl={siteUrl}
                                language={entry.language}
                              />
                            </li>
                          ))}
                        </ul>
                      )}
                      {entry.listingUrl && (
                        <ListingLink
                          href={entry.listingUrl}
                          omits={entry.listingOmits}
                          language={entry.language}
                          noteId={`${entry.id}-listing-note`}
                        />
                      )}
                    </div>
                  ),
                )}
              </div>
              {inactive && (
                <div
                  role="status"
                  className="bg-card border-primary/30 space-y-3 rounded-2xl border border-dashed px-4 py-4 text-center"
                >
                  <MoonStar aria-hidden className="text-primary mx-auto size-6" />
                  <div className="space-y-1">
                    <p className="font-bold">Esta charla quedó inactiva</p>
                    <p className="text-muted-foreground">
                      Pasó un tiempo desde el último mensaje y el asistente ya no la recuerda.
                      Empezá una charla nueva para seguir.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void restart()}
                    className="bg-primary text-primary-foreground focus-visible:ring-ring/50 inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-opacity outline-none hover:opacity-90 focus-visible:ring-[3px]"
                  >
                    <RotateCcw aria-hidden className="size-4" />
                    Nueva charla
                  </button>
                </div>
              )}
              {pending && <TypingIndicator />}
              {!pending && quickReplies.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {quickReplies.map((title) => (
                    <button
                      key={title}
                      type="button"
                      onClick={() => void send(title)}
                      className={CHIP}
                    >
                      {title}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <form
              onSubmit={(event) => {
                event.preventDefault();
                void send(draft);
              }}
              className="bg-card border-t px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
            >
              <div className="flex items-end gap-2">
                <label htmlFor={`${panelId}-input`} className="sr-only">
                  Tu mensaje
                </label>
                <textarea
                  id={`${panelId}-input`}
                  ref={inputRef}
                  value={draft}
                  onChange={(event) => {
                    changeDraft(event.target.value);
                  }}
                  aria-describedby={draft.length >= COUNTER_FROM ? `${panelId}-counter` : undefined}
                  onKeyDown={onKeyDown}
                  rows={1}
                  maxLength={CHAT_MAX_CHARS}
                  disabled={inactive}
                  placeholder={inactive ? 'Empezá una charla nueva' : 'Escribí tu consulta…'}
                  className="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 field-sizing-content max-h-32 min-h-11 flex-1 resize-none rounded-2xl border px-3.5 py-2.5 text-base outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
                />
                <button
                  type="submit"
                  disabled={pending || inactive || draft.trim() === ''}
                  aria-label="Enviar"
                  className="bg-primary text-primary-foreground focus-visible:ring-ring/50 flex size-11 shrink-0 items-center justify-center rounded-full transition-opacity outline-none focus-visible:ring-[3px] disabled:opacity-40"
                >
                  <SendHorizontal aria-hidden className="size-5" />
                </button>
              </div>
              {draft.length >= COUNTER_FROM && (
                <p
                  id={`${panelId}-counter`}
                  aria-live="polite"
                  className={`mt-1.5 px-1 text-right text-xs ${
                    draft.length >= CHAT_MAX_CHARS
                      ? 'text-destructive font-semibold'
                      : 'text-muted-foreground'
                  }`}
                >
                  {draft.length >= CHAT_MAX_CHARS
                    ? `Llegaste al máximo de ${MAX_CHARS_LABEL} caracteres: enviá este mensaje y seguí en otro.`
                    : `${draft.length.toLocaleString('es-AR')} / ${MAX_CHARS_LABEL}`}
                </p>
              )}
              <p className="text-muted-foreground mt-2 text-center text-[11px]">
                Asistente con IA: puede equivocarse. Un asesor confirma cada dato.
              </p>
            </form>
          </section>
        )}
      </div>
      {phase === 'closed' && <ChatLauncherOrbit className={ORBIT} />}
    </>
  );
}

/**
 * Antes del primer mensaje: un consejo discreto para contar todo en un solo mensaje y ejemplos que
 * se cargan en el campo para completarlos.
 */
function FirstMessageTips({ onPick }: { readonly onPick: (text: string) => void }) {
  return (
    <div className="space-y-2.5 pt-1">
      <p className="text-muted-foreground flex items-start gap-1.5 px-1 text-xs leading-snug">
        <Lightbulb aria-hidden className="text-primary/70 mt-px size-3.5 shrink-0" />
        <span>
          Para una respuesta más completa, contame todo en un solo mensaje: qué buscás, si es para
          comprar o alquilar, la zona y tu presupuesto.
        </span>
      </p>
      <div className="flex flex-wrap gap-2">
        {EXAMPLES.map((example) => (
          <button
            key={example.label}
            type="button"
            onClick={() => {
              onPick(example.text);
            }}
            title={`Usar como ejemplo: «${example.text}»`}
            className={CHIP}
          >
            {example.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Al llegar a un límite de mensajes: seguir la consulta por WhatsApp o desde la página de contacto. */
function BusyActions({ onInternalNavigation }: { readonly onInternalNavigation: () => void }) {
  const whatsapp = whatsappHref(BUSY_WHATSAPP_TEXT);
  return (
    <div className="flex flex-wrap gap-2">
      {whatsapp && (
        <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={CHIP}>
          <span className="inline-flex items-center gap-1.5">
            <WhatsAppIcon aria-hidden className="size-4" />
            Seguir por WhatsApp
            <span className="sr-only"> (se abre en otra pestaña)</span>
          </span>
        </a>
      )}
      <Link href={routes.contact()} onClick={onInternalNavigation} className={CHIP}>
        Ver otras vías de contacto
      </Link>
    </div>
  );
}

/** La foto que pidió el agente. Solo se muestran las del propio sitio (`/fotos/…`). */
function ChatPhoto({ url, siteUrl }: { readonly url: string; readonly siteUrl: string }) {
  const path = internalPath(url, siteUrl);
  if (!path?.startsWith('/fotos/')) return null;
  return (
    <SkeletonImage
      src={path}
      alt="Foto de la propiedad"
      width={480}
      height={360}
      sizes="320px"
      className="aspect-4/3 w-full rounded-xl object-cover"
    />
  );
}

/**
 * "Ver todas las opciones en la web": el listado con la búsqueda del agente. Si el listado no
 * aplica alguno de sus filtros (el tope de expensas, por ejemplo), lo dice antes de abrirlo.
 */
function ListingLink({
  href,
  omits,
  language,
  noteId,
}: {
  readonly href: string;
  readonly omits: readonly string[];
  readonly language: 'es' | 'en';
  readonly noteId: string;
}) {
  const partial = omits.length > 0;
  const label =
    language === 'en'
      ? partial
        ? 'See similar options on the website'
        : 'See all the options on the website'
      : partial
        ? 'Ver opciones parecidas en la web'
        : 'Ver todas las opciones en la web';
  return (
    <div className="space-y-1.5">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-describedby={partial ? noteId : undefined}
        className="border-primary/40 text-primary hover:bg-primary/10 focus-visible:ring-ring/50 flex w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed px-3 py-2.5 text-sm font-bold transition-colors outline-none focus-visible:ring-[3px]"
      >
        {label}
        <ExternalLink aria-hidden className="size-4" />
        <span className="sr-only">
          {language === 'en' ? ' (opens in a new tab)' : ' (se abre en otra pestaña)'}
        </span>
      </a>
      {partial && (
        <p id={noteId} className="text-muted-foreground px-2 text-center text-xs leading-snug">
          {language === 'en'
            ? `The website does not filter by: ${omits.join(', ')}. It may show options that do not meet them.`
            : `La web no filtra por: ${omits.join(', ')}. Puede mostrar opciones que no lo cumplen.`}
        </p>
      )}
    </div>
  );
}
