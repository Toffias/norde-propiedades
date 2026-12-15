import {
  LEADS_LOOKBACK_DAYS,
  isLeadPlaceholder,
  type PortalProbe,
  type PortalCredentialsMissingError,
  type ZonapropAdProbes,
  type ZonapropAdRef,
  type ZonapropCallbackTarget,
  type ZonapropSupport,
  type ZonapropTestLeadEvent,
} from '@norde/core/portals';
import { Email, Phone, err, ok, type Clock, type Result } from '@norde/core/shared';

import type { ZonapropApi } from './zonaprop-api';
import { fromDate } from './zonaprop-leads';

/**
 * Las claves con datos de contacto o secretos: su valor se reemplaza por `[oculto]`, para ver si
 * están cargadas sin exponerlas (Ley 25.326).
 */
const CONTACT_KEY =
  /^(e-?mail\w*|mail\w*|telefono\w*|celular\w*|phone\w*|whatsapp\w*|contact(name|email|phone|message)|dni|cuit|cuil|documento\w*|authorizationheadervalue|password)$/i;
/**
 * En las respuestas sobre personas (mensajes de interesados, usuarios, inmobiliarias), también
 * el nombre y el texto que escribieron.
 */
const PERSON_KEY = /^(nombre\w*|apellido\w*|textomensaje|mensaje)$/i;

const HIDDEN = '[oculto]';
const EMAIL_KEY = /^e-?mail$/i;
const PHONE_KEY = /^telefono$/i;

/**
 * El dato de un contacto, oculto pero con lo que decide si entra a la bandeja: si es un relleno del
 * portal ("ANONYMOUS", "–", que no es un dato personal) o un email o un teléfono que no es válido.
 */
function hiddenPersonValue(key: string, value: unknown): unknown {
  if (isBlank(value)) return value;
  if (typeof value !== 'string') return HIDDEN;
  if (isLeadPlaceholder(value)) return `[relleno: ${value.trim()}]`;
  const invalid =
    (EMAIL_KEY.test(key) && Email.create(value).isErr()) ||
    (PHONE_KEY.test(key) && Phone.create(value).isErr());
  return invalid ? '[oculto, no es válido]' : HIDDEN;
}

const DESCRIPTION_KEY = /^descripcion$/i;

const EMAIL = /[^\s@"'<>()[\],;:]+@[^\s@"'<>()[\],;:]+\.[a-z]{2,}/gi;
const SIGNED_URL = /^https?:\/\/\S+\?\S+$/i;
/** Zonaprop nombra el teléfono en sus avisos ("El numero de telefono 549… es invalido"). */
const PHONE_MENTION = /tel[eé]fono|celular|whatsapp|phone/i;
const PHONE_DIGITS = /\+?\d[\d\s().-]{6,}\d/g;

/**
 * Un texto sin los datos personales que trae adentro: los emails, los teléfonos de un mensaje que
 * habla de un teléfono, y los parámetros de una URL (la firma de las fotos en S3).
 */
function withoutPersonalText(text: string): string {
  if (SIGNED_URL.test(text)) return `${text.slice(0, text.indexOf('?'))}?${HIDDEN}`;
  const withoutEmails = text.replace(EMAIL, HIDDEN);
  return PHONE_MENTION.test(withoutEmails)
    ? withoutEmails.replace(PHONE_DIGITS, HIDDEN)
    : withoutEmails;
}

/**
 * El cuerpo sin datos personales ni secretos: cada valor cargado de una clave de contacto pasa a
 * `[oculto]` (con `people`, también nombres y textos, y dice si es un relleno del portal o un dato
 * que no es válido), la descripción del aviso pasa a su largo y
 * de los demás textos se ocultan los emails, los teléfonos y las firmas de las URLs.
 */
export function withoutPersonalData(value: unknown, people = false): unknown {
  if (Array.isArray(value)) return value.map((item) => withoutPersonalData(item, people));
  if (typeof value === 'string') return withoutPersonalText(value);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => {
      if (people && (CONTACT_KEY.test(key) || PERSON_KEY.test(key))) {
        return [key, hiddenPersonValue(key, item)];
      }
      if (CONTACT_KEY.test(key)) return [key, isBlank(item) ? item : HIDDEN];
      if (DESCRIPTION_KEY.test(key) && typeof item === 'string') {
        return [key, { length: item.length }];
      }
      return [key, withoutPersonalData(item, people)];
    }),
  );
}

function isBlank(value: unknown): boolean {
  return value === null || value === undefined || value === '';
}

/** Las listas de fotos, videos y planos del aviso pasan a su cantidad: alcanza para el soporte. */
function withMediaCounts(body: unknown): unknown {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return body;
  const media: unknown = Reflect.get(body, 'multimedia');
  if (media === null || typeof media !== 'object' || Array.isArray(media)) return body;
  const counts = Object.fromEntries(
    Object.entries(media).map(([key, item]) => [
      key,
      Array.isArray(item) ? { count: item.length } : item,
    ]),
  );
  return { ...body, multimedia: counts };
}

/** Si el código de la inmobiliaria aparece en la lista de las asociadas a Norde. */
function containsCode(value: unknown, code: string): boolean {
  if (typeof value === 'string' || typeof value === 'number') return String(value) === code;
  if (Array.isArray(value)) return value.some((item) => containsCode(item, code));
  if (value !== null && typeof value === 'object') {
    return Object.values(value).some((item) => containsCode(item, code));
  }
  return false;
}

/** Si el endpoint respondió bien (2xx): solo así su cuerpo dice algo de la cuenta. */
function isSuccess(probe: PortalProbe): boolean {
  return (
    probe.stage === undefined &&
    typeof probe.status === 'number' &&
    probe.status >= 200 &&
    probe.status < 300
  );
}

const RESOURCES = { property: 'avisos', development: 'desarrollos' } as const;

/** Los datos de contacto ficticios de una consulta de prueba en el sandbox. */
const TEST_CONTACT = {
  contactName: 'Prueba Norde',
  contactEmail: 'prueba@example.com',
  contactPhone: '1100000000',
} as const;

/**
 * El texto de una consulta de prueba, con su hora: el sandbox rechaza una igual a la anterior, y así
 * se puede probar que una persona escriba dos veces por el mismo aviso.
 */
function testMessage(at: Date): string {
  const time = new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    dateStyle: 'short',
    timeStyle: 'medium',
    hourCycle: 'h23',
  }).format(at);
  return `Consulta de prueba generada desde el panel de Norde (sandbox), ${time}.`;
}

/** Los eventos de contacto, como los devuelve Zonaprop en la configuración de callbacks. */
const LEAD_SUBSCRIPTIONS = [
  'EVENTOS_CALLBACK_SUB_CONTACTO',
  'EVENTOS_CALLBACK_SUB_CONTACTO_MENSAJE',
] as const;

const MESSAGES_PAGE_SIZE = 20;
/** La misma página que lee la bandeja (`PullPortalLeads`). */
const INBOX_PAGE_SIZE = 100;
const DAY_MS = 86_400_000;

/**
 * Lecturas de soporte de la API de Zonaprop (Open Navent) para diagnosticar la integración: cada
 * endpoint con su status HTTP y su cuerpo, sin token, sin secretos y sin datos personales. Un
 * endpoint que falla no corta los demás: su status lo explica.
 */
export class ZonapropSupportReader implements ZonapropSupport {
  constructor(private readonly options: { readonly api: ZonapropApi; readonly clock: Clock }) {}

  async probeAds(input: {
    readonly agencyCode: string;
    readonly ads: readonly ZonapropAdRef[];
  }): Promise<Result<readonly ZonapropAdProbes[], PortalCredentialsMissingError>> {
    const results: ZonapropAdProbes[] = [];
    for (const ad of input.ads) {
      const probes = await this.#probeAll(this.#adProbes(input.agencyCode, ad));
      if (probes.isErr()) return err(probes.error);
      results.push({ ...ad, probes: probes.value });
    }
    return ok(results);
  }

  async probeAccount(input: {
    readonly agencyCode: string;
  }): Promise<Result<Readonly<Record<string, PortalProbe>>, PortalCredentialsMissingError>> {
    const agency = `/v1/inmobiliarias/${encodeURIComponent(input.agencyCode)}`;
    // Los contactos de toda la inmobiliaria, tal como los pide la lectura que llena la bandeja: la
    // lista con todos los mensajes y la que deja el último de cada persona por aviso.
    const since = new Date(this.options.clock.now().getTime() - LEADS_LOOKBACK_DAYS * DAY_MS);
    const inbox = new URLSearchParams({
      fromDate: fromDate(since),
      'pageable.page': '0',
      'pageable.size': String(INBOX_PAGE_SIZE),
    });
    const probes = await this.#probeAll({
      availability: { path: `${agency}/disponibilidad` },
      quality: { path: `${agency}/calidad` },
      reputation: { path: `${agency}/reputacion` },
      callbacks: { path: '/v1/configuracion/callbacks' },
      agencies: { path: '/v1/inmobiliarias', people: true },
      inbox: { path: `${agency}/mensajes?${inbox.toString()}`, people: true },
      inboxLatest: {
        path: `/v2/inmobiliarias/${encodeURIComponent(input.agencyCode)}/mensajes?${inbox.toString()}`,
        people: true,
      },
    });
    if (probes.isErr()) return err(probes.error);
    const agencies = probes.value.agencies;
    return ok({
      ...probes.value,
      ...(agencies === undefined
        ? {}
        : {
            agencies: {
              status: agencies.status,
              body: {
                // Si Zonaprop todavía tiene la inmobiliaria asociada a la integración de Norde;
                // `null` si la lista no se pudo leer.
                agencyListed: isSuccess(agencies)
                  ? containsCode(agencies.body, input.agencyCode)
                  : null,
                response: agencies.body,
              },
              ...(agencies.stage === undefined ? {} : { stage: agencies.stage }),
            },
          }),
    });
  }

  async sendTestLead(input: {
    readonly agencyCode: string;
    readonly code: string;
    readonly event: ZonapropTestLeadEvent;
    readonly target: ZonapropCallbackTarget;
  }): Promise<Result<PortalProbe, PortalCredentialsMissingError>> {
    const response = await this.options.api.probe('POST', '/v1/callbacks/generacion/evento', {
      tipoDeEvento: input.event,
      codigoInmobiliaria: input.agencyCode,
      codigoAviso: input.code,
      ...TEST_CONTACT,
      contactMessage: testMessage(this.options.clock.now()),
      configuracionCallback: {
        url: input.target.url,
        authorizationHeaderKey: input.target.headerName,
        authorizationHeaderValue: input.target.headerValue,
        lenguajeCallbackBody: 'ES',
        subscriptions: LEAD_SUBSCRIPTIONS,
      },
    });
    if (response.isErr()) return err({ type: 'PortalCredentialsMissing' });
    return ok({ ...response.value, body: withoutPersonalData(response.value.body, true) });
  }

  /** Qué leer de un aviso: el aviso, su estado, su calidad, su desempeño y sus mensajes. */
  #adProbes(agencyCode: string, ad: ZonapropAdRef) {
    const agency = `/v1/inmobiliarias/${encodeURIComponent(agencyCode)}`;
    const code = encodeURIComponent(ad.code);
    const listing = `${agency}/avisos/${code}`;
    if (ad.kind === 'development') {
      return {
        development: { path: `${agency}/${RESOURCES.development}/${code}`, media: true },
        status: { path: `${listing}/status` },
      };
    }
    return {
      listing: { path: listing, media: true },
      status: { path: `${listing}/status` },
      quality: { path: `${listing}/calidad` },
      discovery: { path: `${listing}/discovery` },
      performance: { path: `${listing}/performance` },
      messages: {
        people: true,
        path: `${listing}/mensajes?${new URLSearchParams({ 'pageable.size': String(MESSAGES_PAGE_SIZE) }).toString()}`,
      },
    };
  }

  /**
   * Corre las lecturas de a una (el sandbox es lento), en el orden en que se piden. Si falla el
   * login, las que faltan repiten esa respuesta sin volver a intentarlo: con Zonaprop caído, cada
   * intento es un error más en los logs.
   */
  async #probeAll(
    requests: Readonly<
      Record<string, { readonly path: string; readonly media?: boolean; readonly people?: boolean }>
    >,
  ): Promise<Result<Record<string, PortalProbe>, PortalCredentialsMissingError>> {
    const probes: Record<string, PortalProbe> = {};
    let loginFailure: PortalProbe | undefined;
    for (const [name, request] of Object.entries(requests)) {
      if (loginFailure) {
        probes[name] = loginFailure;
        continue;
      }
      const response = await this.options.api.probe('GET', request.path);
      if (response.isErr()) return err({ type: 'PortalCredentialsMissing' });
      if (response.value.stage === 'login') {
        loginFailure = response.value;
        probes[name] = loginFailure;
        continue;
      }
      const body = withoutPersonalData(response.value.body, request.people === true);
      probes[name] = {
        status: response.value.status,
        body: request.media === true ? withMediaCounts(body) : body,
      };
    }
    return ok(probes);
  }
}
