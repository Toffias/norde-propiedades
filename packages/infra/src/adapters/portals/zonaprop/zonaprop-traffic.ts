import type { InfraLogger } from '../../../shared/logger';
import {
  HIDDEN,
  cleanText,
  createPortalTraffic,
  redact,
  type PortalTrafficPolicy,
  type SavePortalExchange,
} from '../portal-traffic';

// Lista de campos permitidos: todo lo que no está se oculta, hasta revisar qué contiene. Nunca
// agregar nombres, emails, teléfonos ni el texto que escribió un interesado (Ley 25.326).

/** Códigos, IDs, montos, fechas y coordenadas: se guardan tal cual si tienen esa forma. */
const EXACT = new Set(
  `id idAviso idAvisoNavplat idDesarrolloNavplat idNavplat idnavplat codigoAviso codigoAvisoPadre
 codigoDesarrollo codigoInmobiliaria claveInterna claveReferencia idMensaje idContacto
 idContactoAccion idTipoContacto idEvento idTipo idUbicacion idValor valor monto latitud longitud
 fecha fechaEntrega fromDate pageable.page pageable.size`.split(/\s+/),
);

/** Textos y estructuras del aviso, la cuenta y los errores: pasan por `cleanText`. */
const ALLOWED = new Set(
  `query body content total publicacion tipoDePublicacion titulo descripcion tipoDePropiedad
 localizacion direccion muestraMapa ubicacion precios operacion moneda caracteristicas multimedia
 imagenes videos publicador etapaDesarrollo unidades desarrollos tipoDeAviso estado status errors
 error error_description messageCode messageText code message respuesta disponibles
 planDePublicacion cantidadDisponible cantidadContratado vencimientos cantidad bloqueada puntaje
 tipoDeEvento configuracionCallback lenguajeCallbackBody subscriptions`.split(/\s+/),
);

/** De un callback solo se guarda qué evento es y sobre qué aviso, y lo que contestó Norde. */
const CALLBACK = new Set(['tipoEvento', 'eventType', 'received', 'ignored', 'error']);
const CALLBACK_EXACT = new Set(
  `idEvento idMensaje idContacto idContactoAccion idTipoContacto referencia codigoAviso idAviso
 idAvisoNavplat codigoInmobiliaria fecha`.split(/\s+/),
);

const EXACT_VALUE = /^[\w .,:+/()-]{1,200}$/;
/** El teléfono de la sucursal: se guarda solo su formato, que Zonaprop valida (`WARN-0104`). */
const PUBLISHER_PHONE = 'telefonoDeContacto';
const PHONE_VALUE = /^[+\d\s().-]{1,40}$/;

function isBlank(value: unknown): boolean {
  return value === null || value === undefined || value === '';
}

const REFERENCE =
  /"(?:codigoAviso|idAviso|idAvisoNavplat|claveReferencia|claveInterna|referencia)": "?([^",\n[\]]+)/g;
const PATH_REFERENCE = /\/(?:avisos|desarrollos|asociar)\/(?!online(?:\/|$))([^/]+)/g;

const policy: PortalTrafficPolicy = {
  name: 'Zonaprop',
  webhookPath: '/api/webhooks/portals/zonaprop',
  queryFields: new Set(['pageable.page', 'pageable.size', 'fromDate', 'idAvisoNavplat']),
  // El login manda el secreto del integrador y devuelve el token.
  isPrivate: (path) => path.endsWith('/application/login'),
  redact: (body, direction) => {
    const exact = direction === 'webhook' ? CALLBACK_EXACT : EXACT;
    const allowed = direction === 'webhook' ? CALLBACK : ALLOWED;
    return redact(body, {
      field: (field, value, allow) => {
        // Un dato vacío se muestra vacío: dice si faltaba, sin exponer nada.
        if (isBlank(value)) return value;
        if (exact.has(field) || allowed.has(field)) return allow();
        if (field === PUBLISHER_PHONE && typeof value === 'string' && PHONE_VALUE.test(value)) {
          return value.replace(/\d/g, '#');
        }
        return HIDDEN;
      },
      text: (key, value) => {
        if (exact.has(key)) return EXACT_VALUE.test(value) ? value : HIDDEN;
        return key ? cleanText(value) : HIDDEN;
      },
    });
  },
  references: (path, bodies) =>
    [...path.matchAll(PATH_REFERENCE), ...bodies.matchAll(REFERENCE)].map((match) =>
      (match[1] ?? '').trim(),
    ),
};

/** Registra lo que Norde le manda a Zonaprop, lo que responde y los callbacks que llegan. */
export function createZonapropTraffic(
  save: SavePortalExchange,
  logger: InfraLogger,
  transport: typeof fetch = fetch,
) {
  return createPortalTraffic(policy, save, logger, transport);
}
