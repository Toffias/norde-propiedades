import { AggregateRoot } from '../../shared/domain/aggregate-root';
import type { Id } from '../../shared/domain/id';
import { err, ok, type Result } from '../../shared/domain/result';

import type { ListingEvent } from './listing.events';
import { PORTAL_CATALOG, type ListingOwnerKind, type PortalId } from './portal';

/**
 * Lo que muestra el panel de una publicación: en qué quedó en el portal. `processing` y
 * `payment_required` son avisos que ya existen en el portal (tienen ID) pero todavía no se muestran:
 * el portal procesa las fotos o asigna el cupo, o espera un pago. Solo `published` es un aviso activo.
 */
export const LISTING_STATUSES = [
  'pending',
  'processing',
  'payment_required',
  'published',
  'paused',
  'error',
  'unpublished',
] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

/** Creado en el portal pero todavía sin mostrarse: lo está procesando o espera un pago. */
export type AwaitingListingStatus = 'processing' | 'payment_required';

/** Cómo quedó un aviso recién creado (o encontrado) en el portal. */
export type CreatedListingState = 'active' | AwaitingListingStatus;

/**
 * Lo que se pidió para el aviso: activo, pausado o cerrado. Cerrar es definitivo en el portal
 * (MercadoLibre no reactiva un aviso cerrado): volver a publicar arma un aviso nuevo.
 */
export const LISTING_INTENTS = ['active', 'paused', 'closed'] as const;
export type ListingIntent = (typeof LISTING_INTENTS)[number];

/** Simple o destacado: el nivel de exposición que se paga en el portal. */
export const LISTING_TYPES = ['simple', 'featured'] as const;
export type ListingType = (typeof LISTING_TYPES)[number];

/**
 * Las operaciones que puede llevar un aviso. En los portales con un aviso por operación (ML), cada
 * publicación tiene la suya; en los de un aviso por propiedad (Zonaprop), no tiene ninguna y lleva
 * todas las operaciones con precio.
 */
export const LISTING_OPERATIONS = ['sale', 'rent', 'temporary_rent'] as const;
export type ListingOperation = (typeof LISTING_OPERATIONS)[number];

/**
 * Qué permite hoy la propiedad: ofrecerse, quedar en pausa (reservada o pausada) o nada (vendida,
 * alquilada, retirada, borrador o en la papelera).
 */
export type OwnerAvailability = 'active' | 'paused' | 'closed';

/** El estado de la propiedad (módulo properties) visto por la publicación. */
export function ownerAvailability(status: string, isDeleted: boolean): OwnerAvailability {
  if (isDeleted) return 'closed';
  if (status === 'available') return 'active';
  if (status === 'reserved' || status === 'paused') return 'paused';
  return 'closed';
}

/**
 * Qué permite hoy el emprendimiento: se ofrece mientras está "comercializando" y tiene alguna
 * unidad para publicar; cargando información o sin unidades, queda en pausa (vuelve solo cuando hay
 * unidades). En la papelera, nada.
 */
export function developmentAvailability(input: {
  readonly status: string;
  readonly isDeleted: boolean;
  readonly publishableUnits: number;
}): OwnerAvailability {
  if (input.isDeleted) return 'closed';
  if (input.status !== 'marketing' || input.publishableUnits === 0) return 'paused';
  return 'active';
}

/**
 * Cómo está el aviso en el portal, leído del portal (la conciliación diaria): activo, pausado
 * (por el portal o por alguien en su sitio), cerrado (vencido, dado de baja allá), en proceso
 * (fotos o cupo) o esperando un pago.
 */
export interface RemoteListingState {
  readonly state: 'active' | 'paused' | 'closed' | AwaitingListingStatus;
  /** Por qué lo pausó o lo cerró el portal ("MercadoLibre venció el aviso."), para mostrarlo. */
  readonly reason: string | undefined;
  /** El link del aviso, si el portal lo informa al leerlo (Zonaprop no lo da al publicar). */
  readonly permalink?: string | undefined;
}

export type ListingId = Id<'Listing'>;

/** Lo que se publica: una propiedad suelta o un emprendimiento con sus unidades (por ID). */
export interface ListingOwner {
  readonly kind: ListingOwnerKind;
  readonly id: string;
}

export interface ListingSnapshot {
  readonly id: ListingId;
  readonly portal: PortalId;
  /** La propiedad o el emprendimiento del módulo properties: solo el ID. */
  readonly owner: ListingOwner;
  /** Sin operación: el aviso lleva todas las operaciones de la propiedad (Zonaprop). */
  readonly operation: ListingOperation | undefined;
  readonly listingType: ListingType;
  /** El plan del portal, en los que se elige entre los contratados (en Zonaprop, `SIMPLE`…). */
  readonly plan: string | undefined;
  readonly status: ListingStatus;
  readonly intent: ListingIntent;
  /** ID del aviso en el portal, una vez creado. */
  readonly externalId: string | undefined;
  readonly permalink: string | undefined;
  readonly lastError: string | undefined;
  /** Fallos seguidos desde la última sincronización buena. */
  readonly retryCount: number;
  readonly lastSyncedAt: Date | undefined;
  readonly publishedAt: Date | undefined;
  /** Huella de lo último que se mandó al portal: si no cambió, no se vuelve a mandar. */
  readonly contentHash: string | undefined;
  /**
   * Huella de las fotos que se mandaron (D-28): si no cambiaron, una edición reusa las fotos que el
   * portal ya tiene en vez de mandar otra vez los links firmados. Sin huella, se mandan.
   */
  readonly picturesHash: string | undefined;
  readonly createdAt: Date;
}

/** El motivo que queda cuando el portal no respondió: la cola lo reintenta sola. */
export const PORTAL_UNAVAILABLE_REASON = 'El portal no respondió.';
/**
 * El mismo motivo antes de #308, que prometía un reintento "en unos minutos" aunque la cola ya los
 * hubiera agotado. La migración 0082 lo reemplaza; se sigue reconociendo por si queda alguno.
 */
export const LEGACY_PORTAL_UNAVAILABLE_REASON =
  'El portal no respondió. Se vuelve a intentar en unos minutos.';

/**
 * Cuánto dura la ventana de reintentos automáticos después del último intento fallido: la cola
 * reintenta 5 veces, de 30 segundos a 10 minutos entre uno y otro (unos 15 minutos en total).
 */
export const AUTOMATIC_RETRY_WINDOW_MS = 15 * 60_000;

/**
 * Qué pasa con una publicación que quedó en error porque el portal no respondió: `soon` (la cola
 * todavía la reintenta), `daily` (se agotaron los reintentos; la conciliación diaria la retoma
 * porque el aviso ya existe en el portal) o `manual` (se agotaron y nada la retoma solo: hay que
 * sincronizar a mano o, si es un alta sin confirmar, decidir el reintento).
 */
export type ListingAutomaticRetry = 'soon' | 'daily' | 'manual';

/** Lo que hay que hacer en el portal para dejar el aviso como corresponde. */
export type ListingSyncStep =
  | { readonly kind: 'create' }
  | { readonly kind: 'update'; readonly activate: boolean; readonly contentChanged: boolean }
  | { readonly kind: 'pause'; readonly contentChanged: boolean }
  | { readonly kind: 'close' }
  /** Nunca llegó al portal: no hay nada que llamar, solo dejar el estado. */
  | { readonly kind: 'mark'; readonly status: 'paused' | 'unpublished' }
  | { readonly kind: 'none' };

export interface ListingClosedError {
  readonly type: 'ListingClosed';
}

export interface ListingNotClosedError {
  readonly type: 'ListingNotClosed';
}

/**
 * El aviso de un emprendimiento no se pasa a simple o destacado: el tipo lo da el paquete de
 * emprendimientos (MercadoLibre) o el plan (Zonaprop).
 */
export interface ListingTypeFixedError {
  readonly type: 'ListingTypeFixed';
}

/**
 * Publicación de una propiedad en un portal (de una operación, o de todas en un solo aviso) o de un
 * emprendimiento con sus unidades.
 */
export class Listing extends AggregateRoot<ListingId, ListingEvent> {
  #state: ListingSnapshot;

  private constructor(snapshot: ListingSnapshot) {
    super(snapshot.id);
    this.#state = snapshot;
  }

  /** Se pide publicar: queda pendiente hasta que el job lo crea en el portal. */
  static request(input: {
    readonly id: ListingId;
    readonly portal: PortalId;
    readonly owner: ListingOwner;
    readonly operation: ListingOperation | undefined;
    readonly listingType: ListingType;
    readonly plan: string | undefined;
    readonly now: Date;
  }): Listing {
    const listing = new Listing({
      id: input.id,
      portal: input.portal,
      owner: input.owner,
      operation: input.operation,
      listingType: input.listingType,
      plan: input.plan,
      status: 'pending',
      intent: 'active',
      externalId: undefined,
      permalink: undefined,
      lastError: undefined,
      retryCount: 0,
      lastSyncedAt: undefined,
      publishedAt: undefined,
      contentHash: undefined,
      picturesHash: undefined,
      createdAt: input.now,
    });
    listing.requestSync(input.now);
    return listing;
  }

  /**
   * Un aviso que ya estaba online en el portal (lo publicó otro sistema) y Norde toma, sin
   * republicarlo. La huella es la del contenido de hoy: el aviso queda como estaba hasta que cambie
   * algo de la propiedad, y ahí lo actualiza Norde. No pide sincronizar.
   */
  static linked(input: {
    readonly id: ListingId;
    readonly portal: PortalId;
    readonly owner: ListingOwner;
    readonly operation: ListingOperation | undefined;
    /** Simple o destacado, como está en el portal; si el portal no lo informa, simple. */
    readonly listingType?: ListingType;
    readonly plan: string | undefined;
    readonly externalId: string;
    readonly permalink: string | undefined;
    readonly contentHash: string;
    readonly now: Date;
  }): Listing {
    return new Listing({
      id: input.id,
      portal: input.portal,
      owner: input.owner,
      operation: input.operation,
      listingType: input.listingType ?? 'simple',
      plan: input.plan,
      status: 'published',
      intent: 'active',
      externalId: input.externalId,
      permalink: input.permalink,
      lastError: undefined,
      retryCount: 0,
      lastSyncedAt: input.now,
      publishedAt: input.now,
      contentHash: input.contentHash,
      // Las fotos del aviso tomado son las de quien lo publicó: la primera edición manda las nuestras.
      picturesHash: undefined,
      createdAt: input.now,
    });
  }

  static restore(snapshot: ListingSnapshot): Listing {
    return new Listing(snapshot);
  }

  get portal(): PortalId {
    return this.#state.portal;
  }

  get owner(): ListingOwner {
    return this.#state.owner;
  }

  /** Cerrado en el portal y sin pedido de volver a publicar: no hay nada más que sincronizar. */
  get isFinished(): boolean {
    return this.#state.intent === 'closed' && this.#state.status === 'unpublished';
  }

  /** Un alta fallida de ML sin ID podría consumir otro cupo si una edición vuelve a enviarla. */
  get requiresCreationRetry(): boolean {
    return this.#state.status === 'error' && this.isUnconfirmedCreation;
  }

  get isUnconfirmedCreation(): boolean {
    const { intent, portal, externalId } = this.#state;
    return (
      (portal === 'mercadolibre' || portal === 'mercadolibre_developments') &&
      intent !== 'closed' &&
      externalId === undefined
    );
  }

  /**
   * Si el portal no respondió, cuándo se vuelve a intentar sin que nadie haga nada. Sin ese motivo
   * (otro error o sin error) no hay reintento automático que informar.
   */
  automaticRetry(now: Date): ListingAutomaticRetry | undefined {
    const { status, lastError, lastSyncedAt, externalId } = this.#state;
    if (status !== 'error') return undefined;
    if (lastError !== PORTAL_UNAVAILABLE_REASON && lastError !== LEGACY_PORTAL_UNAVAILABLE_REASON) {
      return undefined;
    }
    if (this.requiresCreationRetry) return 'manual';
    if (
      lastSyncedAt !== undefined &&
      now.getTime() - lastSyncedAt.getTime() < AUTOMATIC_RETRY_WINDOW_MS
    ) {
      return 'soon';
    }
    return externalId === undefined ? 'manual' : 'daily';
  }

  /** Solo desde la acción explícita, bajo el bloqueo de la publicación. */
  retryCreation(
    now: Date,
    recovered?: {
      readonly remoteId: string;
      readonly permalink: string | undefined;
    },
  ): boolean {
    if (!this.requiresCreationRetry || this.#state.intent !== 'active') return false;
    // Si el catálogo encontró el intento propio, la sincronización debe actualizar ese mismo aviso.
    this.#state = {
      ...this.#state,
      status: 'pending',
      lastError: undefined,
      ...(recovered && {
        externalId: recovered.remoteId,
        publishedAt: now,
        permalink: recovered.permalink,
        contentHash: undefined,
        picturesHash: undefined,
      }),
    };
    return true;
  }

  /** Pide sincronizar con el portal (lo hace un job). Un aviso terminado no se sincroniza. */
  requestSync(now: Date): void {
    if (this.isFinished || this.requiresCreationRetry) return;
    this.record({
      type: 'portals.listing_sync_requested',
      aggregateId: this.id,
      occurredAt: now,
      payload: {
        listingId: this.id,
        ownerKind: this.#state.owner.kind,
        ownerId: this.#state.owner.id,
      },
    });
  }

  /**
   * Pide leer cómo quedó el aviso en el portal (lo hace un job). Sincronizar solo manda lo que
   * cambió en Norde: si el aviso se cerró o se pausó desde el portal, no se entera. Solo en portales
   * que se concilian, y con un aviso que llegó al portal y no está dado de baja.
   */
  requestPortalCheck(now: Date): void {
    const { externalId, status, portal } = this.#state;
    if (externalId === undefined || status === 'pending' || status === 'unpublished') return;
    if (!PORTAL_CATALOG[portal].reconciles) return;
    this.record({
      type: 'portals.listing_changed_on_portal',
      aggregateId: this.id,
      occurredAt: now,
      payload: { listingId: this.id },
    });
  }

  /** Pausa el aviso en el portal. Uno cerrado no se pausa. */
  pause(now: Date): Result<boolean, ListingClosedError> {
    return this.#intend('paused', now);
  }

  /** Lo vuelve a activar después de pausarlo. Uno cerrado no se reactiva: se vuelve a publicar. */
  resume(now: Date): Result<boolean, ListingClosedError> {
    return this.#intend('active', now);
  }

  /** Lo da de baja en el portal. Es definitivo: para volver hay que publicar de nuevo. */
  unpublish(now: Date): boolean {
    if (this.#state.intent === 'closed') return false;
    this.#state = { ...this.#state, intent: 'closed' };
    this.requestSync(now);
    return true;
  }

  /**
   * Toma un aviso que ya estaba online en el portal para una publicación dada de baja (como
   * `Listing.linked`, sobre la que ya existía). Solo desde una publicación cerrada.
   */
  adopt(input: {
    readonly listingType?: ListingType;
    readonly plan: string | undefined;
    readonly externalId: string;
    readonly permalink: string | undefined;
    readonly contentHash: string;
    readonly now: Date;
  }): Result<void, ListingNotClosedError> {
    if (this.#state.intent !== 'closed') return err({ type: 'ListingNotClosed' });
    this.#state = {
      ...this.#state,
      listingType: input.listingType ?? this.#state.listingType,
      plan: input.plan,
      status: 'published',
      intent: 'active',
      externalId: input.externalId,
      permalink: input.permalink,
      lastError: undefined,
      retryCount: 0,
      lastSyncedAt: input.now,
      publishedAt: input.now,
      contentHash: input.contentHash,
      picturesHash: undefined,
    };
    return ok(undefined);
  }

  /** Vuelve a publicar un aviso dado de baja: es un aviso nuevo en el portal. */
  republish(
    exposure: { readonly listingType: ListingType; readonly plan: string | undefined },
    now: Date,
  ): Result<void, ListingNotClosedError> {
    if (this.#state.intent !== 'closed') return err({ type: 'ListingNotClosed' });
    this.#state = {
      ...this.#state,
      listingType: exposure.listingType,
      plan: exposure.plan,
      intent: 'active',
      status: 'pending',
      externalId: undefined,
      permalink: undefined,
      lastError: undefined,
      retryCount: 0,
      contentHash: undefined,
      picturesHash: undefined,
      publishedAt: undefined,
    };
    this.requestSync(now);
    return ok(undefined);
  }

  /** Simple o destacado. Sin cambios, devuelve `false`. */
  changeType(
    listingType: ListingType,
    now: Date,
  ): Result<boolean, ListingClosedError | ListingTypeFixedError> {
    if (this.#state.owner.kind === 'development') return err({ type: 'ListingTypeFixed' });
    if (this.#state.intent === 'closed') return err({ type: 'ListingClosed' });
    if (this.#state.listingType === listingType) return ok(false);
    this.#state = { ...this.#state, listingType, contentHash: undefined };
    this.requestSync(now);
    return ok(true);
  }

  /** Cambia el plan (en Zonaprop, consume un crédito del plan nuevo). Sin cambios, `false`. */
  changePlan(plan: string, now: Date): Result<boolean, ListingClosedError> {
    if (this.#state.intent === 'closed') return err({ type: 'ListingClosed' });
    if (this.#state.plan === plan) return ok(false);
    this.#state = { ...this.#state, plan, contentHash: undefined };
    this.requestSync(now);
    return ok(true);
  }

  /**
   * Qué hacer en el portal: manda lo que se pidió y lo que permite la propiedad. Una propiedad que
   * ya no se ofrece cierra el aviso; reservada o pausada, lo pausa.
   */
  plan(owner: OwnerAvailability, contentHash: string): ListingSyncStep {
    const { intent, externalId, status } = this.#state;
    const contentChanged = contentHash !== this.#state.contentHash || status === 'error';
    const target: OwnerAvailability =
      intent === 'closed' || owner === 'closed'
        ? 'closed'
        : intent === 'paused' || owner === 'paused'
          ? 'paused'
          : 'active';

    if (target === 'closed') {
      if (externalId !== undefined && status !== 'unpublished') return { kind: 'close' };
      return status === 'unpublished' && intent === 'closed'
        ? { kind: 'none' }
        : { kind: 'mark', status: 'unpublished' };
    }
    if (externalId === undefined) {
      return target === 'active'
        ? { kind: 'create' }
        : status === 'paused'
          ? { kind: 'none' }
          : { kind: 'mark', status: 'paused' };
    }
    if (target === 'paused') {
      return status === 'paused' && !contentChanged
        ? { kind: 'none' }
        : { kind: 'pause', contentChanged };
    }
    const activate = status === 'paused';
    return activate || contentChanged
      ? { kind: 'update', activate, contentChanged }
      : { kind: 'none' };
  }

  /**
   * Si hay que mandar las fotos con el contenido: cambiaron desde el último envío, nunca se mandaron
   * desde Norde (un aviso tomado de otro sistema) o la última sincronización falló.
   */
  picturesChanged(picturesHash: string): boolean {
    return picturesHash !== this.#state.picturesHash || this.#state.status === 'error';
  }

  /** El portal recibió las fotos de `picturesHash` (en un alta o una edición con contenido). */
  recordPicturesSent(picturesHash: string): void {
    this.#state = { ...this.#state, picturesHash };
  }

  /**
   * El aviso se creó en el portal (o se encontró uno que ya se había creado). El ID queda siempre:
   * los reintentos siguen sobre ese aviso. Sin `state`, el portal lo dejó activo. Si todavía lo
   * procesa o espera un pago, queda así (con el motivo, si lo hay) hasta que la conciliación lo vea
   * activo.
   *
   * Con `contentPending`, el aviso existe pero el portal no confirmó su contenido (datos,
   * descripción o fotos): no queda la huella, para que la próxima sincronización lo vuelva a
   * mandar al mismo aviso, y se pide esa sincronización ya.
   */
  recordCreated(input: {
    readonly externalId: string;
    readonly permalink: string | undefined;
    readonly contentHash: string;
    readonly now: Date;
    readonly state?: CreatedListingState;
    readonly reason?: string;
    readonly contentPending?: boolean;
  }): void {
    const state = input.state ?? 'active';
    const pending = input.contentPending === true;
    this.#state = {
      ...this.#succeeded(input.now),
      status: state === 'active' ? 'published' : state,
      lastError: state === 'active' ? undefined : input.reason,
      externalId: input.externalId,
      permalink: input.permalink,
      contentHash: pending ? undefined : input.contentHash,
      picturesHash: pending ? undefined : this.#state.picturesHash,
      publishedAt: input.now,
    };
    if (pending) this.requestSync(input.now);
  }

  /**
   * Se pidió activarlo pero el portal todavía lo procesa o espera un pago: queda en ese estado, con
   * el motivo, y la conciliación lo pasa a publicado cuando el portal lo muestre.
   */
  recordAwaiting(
    status: AwaitingListingStatus,
    contentHash: string | undefined,
    now: Date,
    reason?: string,
  ): void {
    this.#state = {
      ...this.#succeeded(now),
      status,
      lastError: reason,
      contentHash: contentHash ?? this.#state.contentHash,
    };
  }

  /** El aviso quedó activo con el contenido de `contentHash`; con `permalink`, el link nuevo. */
  recordActive(contentHash: string, now: Date, permalink?: string): void {
    this.#state = {
      ...this.#succeeded(now),
      status: 'published',
      contentHash,
      permalink: permalink ?? this.#state.permalink,
    };
  }

  /**
   * Se revisó el aviso y el portal ya estaba al día: no había nada que mandar. Queda la hora de la
   * revisión, para que el equipo vea que se sincronizó. Solo en un aviso sano (publicado o pausado):
   * uno con error sigue mostrando cuándo falló. Devuelve si cambió algo.
   */
  recordUpToDate(now: Date): boolean {
    if (this.#state.status === 'pending' || this.#state.status === 'error') return false;
    if (this.#state.status === 'unpublished') return false;
    this.#state = { ...this.#state, lastSyncedAt: now };
    return true;
  }

  /**
   * El aviso quedó pausado (o nunca se creó y queda en pausa). Con `reason`, queda el motivo a la
   * vista: Norde lo pausó por algo que el equipo tiene que resolver (la propiedad quedó sin precio)
   * o el portal lo dejó pausado aunque se pidió activarlo (lo está moderando).
   */
  recordPaused(contentHash: string | undefined, now: Date, reason?: string): void {
    this.#state = {
      ...this.#succeeded(now),
      status: 'paused',
      lastError: reason,
      contentHash: contentHash ?? this.#state.contentHash,
    };
  }

  /**
   * El aviso quedó cerrado. Cerrar es definitivo: la intención pasa a cerrado. Con `reason`, queda
   * a la vista por qué: Norde no lo pidió, se cerró en el portal.
   */
  recordClosed(now: Date, reason?: string): void {
    this.#state = {
      ...this.#succeeded(now),
      status: 'unpublished',
      intent: 'closed',
      lastError: reason,
    };
  }

  /**
   * Refleja lo que pasó en el portal sin que Norde lo pidiera (la conciliación diaria). Devuelve si
   * la publicación cambió.
   * - Cerrado allá (vencido, dado de baja): queda dada de baja, con el motivo. Volver a mostrarlo
   *   es "Volver a publicar", como cualquier aviso cerrado.
   * - Pausado allá (moderación, o alguien lo pausó en el portal): queda pausada, con el motivo si el
   *   equipo lo quería activo. No se reactiva sola: hay que resolverlo en el portal y sincronizar.
   *   Si Norde ya la había pausado (el equipo, una reserva, sin precio), queda como está.
   * - Activo allá: si estaba pausada por el portal, vuelve a publicada; si el equipo la había
   *   pausado, se pide sincronizar para pausarlo otra vez. Un error de la última sincronización
   *   queda a la vista: es sobre el contenido, no sobre el estado.
   * - En proceso o esperando un pago allá: queda así, con el motivo. Cuando el portal lo muestra
   *   activo, pasa a publicada.
   * Las que nunca llegaron al portal o ya están dadas de baja no se tocan. Si el portal informa el
   * link del aviso y la publicación no lo tenía (o cambió), se guarda.
   */
  reconcile(remote: RemoteListingState, now: Date): boolean {
    const { externalId, status } = this.#state;
    if (externalId === undefined || status === 'pending' || status === 'unpublished') return false;
    const permalink = remote.permalink ?? this.#state.permalink;
    const linked = permalink !== this.#state.permalink;
    if (linked) this.#state = { ...this.#state, permalink };
    return this.#reconcileState(remote, now) || linked;
  }

  #reconcileState(remote: RemoteListingState, now: Date): boolean {
    const { status, intent } = this.#state;

    if (remote.state === 'closed') {
      this.#state = {
        ...this.#state,
        status: 'unpublished',
        intent: 'closed',
        lastError: remote.reason,
        lastSyncedAt: now,
      };
      return true;
    }
    if (remote.state === 'processing' || remote.state === 'payment_required') {
      if (status === remote.state && this.#state.lastError === remote.reason) return false;
      // Un error de la última sincronización queda a la vista: es sobre el contenido.
      if (status === 'error' || status === 'paused') return false;
      this.#state = {
        ...this.#state,
        status: remote.state,
        lastError: remote.reason,
        lastSyncedAt: now,
      };
      return true;
    }
    if (remote.state === 'paused') {
      // Ya en pausa por Norde (el equipo, la propiedad reservada o sin precio): queda su motivo.
      if (status === 'paused') return false;
      const reason = intent === 'paused' ? undefined : remote.reason;
      this.#state = { ...this.#state, status: 'paused', lastError: reason, lastSyncedAt: now };
      return true;
    }
    if (intent === 'paused') {
      if (status === 'published') return false;
      this.#state = {
        ...this.#state,
        status: 'published',
        lastError: undefined,
        lastSyncedAt: now,
      };
      this.requestSync(now);
      return true;
    }
    if (status === 'processing' || status === 'payment_required') {
      // El portal terminó de procesarlo (o se pagó): recién ahora es un aviso activo.
      this.#state = {
        ...this.#state,
        status: 'published',
        lastError: undefined,
        lastSyncedAt: now,
      };
      return true;
    }
    if (status !== 'paused') return false;
    this.#state = { ...this.#state, status: 'published', lastError: undefined, lastSyncedAt: now };
    // Si la propiedad sigue reservada o sin precio, la sincronización lo vuelve a pausar.
    this.requestSync(now);
    return true;
  }

  /** El portal rechazó el cambio o no respondió. Queda el motivo a la vista. */
  recordFailure(reason: string, now: Date): void {
    this.#state = {
      ...this.#state,
      status: 'error',
      lastError: reason,
      retryCount: this.#state.retryCount + 1,
      lastSyncedAt: now,
    };
    this.record({
      type: 'portals.listing_sync_failed',
      aggregateId: this.id,
      occurredAt: now,
      payload: {
        listingId: this.id,
        ownerKind: this.#state.owner.kind,
        ownerId: this.#state.owner.id,
        portal: this.#state.portal,
        reason,
      },
    });
  }

  toSnapshot(): ListingSnapshot {
    return this.#state;
  }

  #succeeded(now: Date): ListingSnapshot {
    return { ...this.#state, lastError: undefined, retryCount: 0, lastSyncedAt: now };
  }

  #intend(intent: 'active' | 'paused', now: Date): Result<boolean, ListingClosedError> {
    if (this.#state.intent === 'closed') return err({ type: 'ListingClosed' });
    if (this.#state.intent === intent) return ok(false);
    this.#state = { ...this.#state, intent };
    this.requestSync(now);
    return ok(true);
  }
}
