import 'server-only';

import { isIP } from 'node:net';

import { z } from 'zod';

// Único archivo de la app que lee process.env. Se valida al primer uso (no en build).

/** Un tope por IP: `máximo/segundos` (`10/300` son 10 pedidos cada 5 minutos). */
const IpLimitSchema = z
  .string()
  .regex(/^\d+\/\d+$/, 'Use max/seconds, like 10/300')
  .transform((value) => {
    const [max = 0, seconds = 0] = value.split('/').map(Number);
    return { max, windowMs: seconds * 1000 };
  })
  .refine((limit) => limit.max > 0 && limit.windowMs > 0, 'Max and seconds must be positive');

/** IPs o rangos CIDR separados por comas (`203.0.113.7, 2001:db8::/48`). */
const IpListSchema = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry !== ''),
  )
  .refine(
    (entries) =>
      entries.every((entry) => {
        const [address = '', prefix] = entry.split('/');
        const version = isIP(address);
        if (version === 0) return false;
        if (prefix === undefined) return true;
        const bits = Number(prefix);
        return Number.isInteger(bits) && bits >= 0 && bits <= (version === 4 ? 32 : 128);
      }),
    'Every entry must be an IP or a CIDR range',
  );

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  /** Firma las cookies de sesión. Generalo con `openssl rand -base64 32`. */
  BETTER_AUTH_SECRET: z.string().min(32),
  /** URL pública del panel, sin barra final (`https://gestion.norde.com.ar`). */
  BETTER_AUTH_URL: z.url({ protocol: /^https?$/ }),

  /** Storage de archivos: `local` (disco, para desarrollo) o `s3` (Cloudflare R2 o AWS S3). */
  /** Sin valor, `local`; en producción es obligatorio elegirlo. */
  STORAGE_DRIVER: z.enum(['local', 's3']).optional(),
  STORAGE_LOCAL_DIR: z.string().default('.storage'),
  /** R2: `https://<account>.r2.cloudflarestorage.com`. Sin valor, AWS S3. */
  S3_ENDPOINT: z.url({ protocol: /^https$/ }).optional(),
  S3_REGION: z.string().optional(),
  S3_BUCKET: z.string().optional(),
  /** Carpeta del bucket, para compartirlo con otros proyectos (`norde-uat`). Sin valor, la raíz. */
  S3_PREFIX: z
    .string()
    .regex(/^[a-z0-9][a-z0-9._-]*(\/[a-z0-9][a-z0-9._-]*)*$/, 'A folder like norde-uat')
    .optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),

  /** Resend. Sin API key o remitente, el envío de emails avisa que falta configurarlo. */
  RESEND_API_KEY: z.string().optional(),
  /** Dirección de envío en un dominio verificado en Resend. */
  MAIL_FROM_ADDRESS: z.email().optional(),

  /**
   * Geocodificación con Nominatim (OpenStreetMap): la app y un contacto, como pide su política de
   * uso (`NordePropiedades/1.0 (sistemas@norde.com.ar)`).
   */
  GEOCODER_USER_AGENT: z.string().min(3).default('NordePropiedades/1.0 (panel de gestion)'),
  /** Otra instancia de Nominatim. Sin valor, la pública de OpenStreetMap. */
  GEOCODER_URL: z.url({ protocol: /^https?$/ }).optional(),
  /** "Completar con IA" en la descripción de la ficha (#268). Sin clave, el botón no aparece. */
  OPENAI_API_KEY: z.string().min(1).optional(),
  OPENAI_DESCRIPTION_MODEL: z.string().min(1).default('gpt-5-mini'),
  /**
   * Teselas del mapa de los PDF (#175), con `{z}`, `{x}` e `{y}`. Sin valor, las públicas de
   * OpenStreetMap (las del mapa del panel); se piden con `GEOCODER_USER_AGENT`.
   */
  MAP_TILES_URL: z
    .string()
    .regex(/^https?:\/\/.*\{z\}.*\{x\}.*\{y\}/, 'Tiene que tener {z}, {x} e {y}')
    .optional(),

  /**
   * Relay del outbox y workers de pg-boss (ADR 0021): variantes de fotos, PDF, importaciones,
   * reglas de oportunidades, supresión y unificación. Con `false`, los eventos esperan en el outbox.
   */
  JOBS_ENABLED: z.stringbool().default(true),
  /** Avisos al equipo cuando entra una oportunidad (Slack, Teams, n8n…). Sin URL, van al log. */
  TEAM_WEBHOOK_URL: z.url().optional(),
  TEAM_WEBHOOK_TOKEN: z.string().min(1).optional(),

  /**
   * Secreto compartido con apps/web para firmar cada consulta (HMAC-SHA256 del body crudo). Sin
   * secreto, el webhook de consultas de la web no se expone.
   */
  INQUIRY_WEBHOOK_SECRET: z.string().min(32).optional(),
  /** Pedidos rechazados (sin firma válida) por minuto por IP al webhook de consultas. */
  INQUIRY_WEBHOOK_RATE_PER_MINUTE: z.coerce.number().int().positive().default(60),
  /**
   * Consultas firmadas por minuto, en total. apps/web ya limita a cada visitante (5 cada 10
   * minutos): este tope solo corta un bucle o un secreto filtrado.
   */
  INQUIRY_WEBHOOK_SIGNED_RATE_PER_MINUTE: z.coerce.number().int().positive().default(600),
  /**
   * Servidor MCP del panel (`/api/mcp`, ADR 0057): el token Bearer que manda el cliente y el
   * usuario en cuyo nombre actúa (sus permisos y su auditoría). Los dos o ninguno; sin ellos, el
   * endpoint no se expone. Generá el token con `openssl rand -base64 48`.
   */
  MCP_API_TOKEN: z.string().min(32).optional(),
  MCP_ACTOR_USER_ID: z.uuid().optional(),
  /** Pedidos rechazados (sin token válido) por minuto por IP al endpoint MCP. */
  MCP_REJECTED_PER_MINUTE: z.coerce.number().int().positive().default(10),
  /**
   * Revalidación del sitio público (ADR 0023): `https://<web>/api/revalidate` y el secreto que
   * comparte con apps/web (HMAC-SHA256 del body). Las dos o ninguna; sin ellas, la web se
   * refresca sola cada hora.
   */
  WEB_REVALIDATE_URL: z.url({ protocol: /^https?$/ }).optional(),
  /**
   * URL del sitio público, sin barra final (`https://norde.com.ar`): los links de los envíos de
   * propiedades (#104) apuntan a `<sitio>/e/<token>`. Sin ella, no se puede enviar.
   */
  PUBLIC_SITE_URL: z.url({ protocol: /^https?$/ }).optional(),
  WEB_REVALIDATE_SECRET: z.string().min(32).optional(),
  /** Reglas de asignación de consultas (#48): en pausa hasta que Norde las use. */
  INQUIRY_RULES_ENABLED: z.stringbool().default(false),
  /**
   * Derivación por chances de los emprendimientos (#7): Norde no la usa en Tokko. Apagada, no hay
   * pestaña Derivación y la consulta por un emprendimiento se trata como la de una propiedad.
   */
  DEVELOPMENT_CHANCES_ENABLED: z.stringbool().default(false),
  /** Mi empresa → Marca de agua y "Agregar marca de agua" al subir fotos: Norde la usa (#268). */
  WATERMARK_ENABLED: z.stringbool().default(true),
  /** Funciones de Tokko que Norde no usa hoy (#50): construidas, pero ocultas hasta que las pidan. */
  REFERENCE_CODES_ENABLED: z.stringbool().default(false),
  TEAMS_ENABLED: z.stringbool().default(false),
  CUSTOM_ATTRIBUTES_ENABLED: z.stringbool().default(false),
  /**
   * Comisión, tasadores, usuario de mantenimiento y ubicación de las llaves en la ficha (#268):
   * Norde no los usa. Los datos que ya estén cargados se conservan.
   */
  PROPERTY_INTERNAL_EXTRAS_ENABLED: z.stringbool().default(false),
  /** Recorridos 360 por link en la Multimedia de las fichas: Norde hoy solo carga videos. */
  TOURS_360_ENABLED: z.stringbool().default(false),

  /** Difusión en portales (#14): Mi empresa → Portales y la pestaña Difusión. En construcción. */
  PORTALS_ENABLED: z.stringbool().default(false),
  /**
   * Cifra los tokens de los portales en la base (AES-256-GCM). 32 bytes en base64:
   * `openssl rand -base64 32`. Cambiarla obliga a volver a conectar las cuentas.
   */
  PORTALS_SECRET_KEY: z
    .base64()
    .refine((value) => Buffer.from(value, 'base64').length === 32, '32 bytes in base64')
    .optional(),
  /** App de MercadoLibre (DevCenter). Las tres o ninguna. */
  MERCADOLIBRE_CLIENT_ID: z.string().min(1).optional(),
  MERCADOLIBRE_CLIENT_SECRET: z.string().min(1).optional(),
  /** La URL de vuelta registrada en la app, exacta: `<panel>/api/portals/mercadolibre/callback`. */
  MERCADOLIBRE_REDIRECT_URI: z.url({ protocol: /^https$/ }).optional(),
  /**
   * API de Open Navent para Zonaprop, con las credenciales de integrador de Norde. Las tres o
   * ninguna. Producción: `https://api-zp-open.navent.com`; el sandbox tiene otra URL.
   */
  ZONAPROP_API_URL: z.url({ protocol: /^https$/ }).optional(),
  ZONAPROP_CLIENT_ID: z.string().min(1).optional(),
  ZONAPROP_CLIENT_SECRET: z.string().min(1).optional(),
  /**
   * Token que Zonaprop manda en el header `x-norde-token` cuando avisa que llegó un contacto
   * (callbacks). Sin token, no hay avisos: las consultas llegan igual, cada 10 minutos.
   */
  ZONAPROP_CALLBACK_TOKEN: z.string().min(32).optional(),
  /**
   * API key de Norde en Tokko Broker (Mi empresa → Permisos), para traer las propiedades con sus
   * fotos durante la migración (#17). Sin key, no se muestra la opción.
   */
  TOKKO_API_KEY: z.string().min(1).optional(),
  /** Minutos que dura el código de la verificación en dos pasos por email (ADR 0063). */
  TWO_FACTOR_EMAIL_CODE_MINUTES: z.coerce.number().int().min(1).max(60).default(10),
  /** Intentos por código por email: agotados, hay que pedir otro. */
  TWO_FACTOR_EMAIL_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),
  // Límite por IP y bloqueo de los endpoints anónimos (ADR 0063).
  /** Interruptor: `false` apaga límites y bloqueos. */
  IP_GUARD_ENABLED: z.stringbool().default(true),
  /** Detrás de Nginx: el IP sale del último valor de `X-Forwarded-For`. Sin proxy, `false`. */
  IP_GUARD_TRUST_PROXY: z.stringbool().default(true),
  /** IPs o rangos que nunca se limitan. Las direcciones locales y privadas ya están exentas. */
  IP_GUARD_EXEMPT_IPS: IpListSchema,
  /** Minutos de bloqueo para el IP que pasa cualquier tope. */
  IP_GUARD_BLOCK_MINUTES: z.coerce.number().int().positive().default(60),
  /** Ingreso y segundo factor. */
  IP_GUARD_LOGIN: IpLimitSchema.prefault('10/300'),
  /** Alta, olvido de contraseña y reenvío de confirmación. */
  IP_GUARD_ACCOUNT: IpLimitSchema.prefault('5/3600'),
  /** Verificación de email y blanqueo con token. */
  IP_GUARD_TOKEN: IpLimitSchema.prefault('5/600'),
  /** Formularios públicos del sitio. */
  IP_GUARD_FORMS: IpLimitSchema.prefault('5/3600'),
});

const MERCADOLIBRE_APP = [
  'MERCADOLIBRE_CLIENT_ID',
  'MERCADOLIBRE_CLIENT_SECRET',
  'MERCADOLIBRE_REDIRECT_URI',
] as const;

const ZONAPROP_API = ['ZONAPROP_API_URL', 'ZONAPROP_CLIENT_ID', 'ZONAPROP_CLIENT_SECRET'] as const;

/** Con `STORAGE_DRIVER=s3`, las credenciales y el bucket son obligatorios. */
const S3_REQUIRED = ['S3_REGION', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'] as const;

const ValidatedEnvSchema = EnvSchema.superRefine((env, context) => {
  // Las cookies de sesión de Better Auth son `secure` solo con https. Localhost queda afuera: el
  // e2e corre el build de producción en la máquina.
  const authUrl = new URL(env.BETTER_AUTH_URL);
  const local = authUrl.hostname === 'localhost' || authUrl.hostname === '127.0.0.1';
  if (env.NODE_ENV === 'production' && authUrl.protocol !== 'https:' && !local) {
    context.addIssue({
      code: 'custom',
      path: ['BETTER_AUTH_URL'],
      message: 'Must be https in production',
    });
  }
  // Un deploy sin el driver guardaría los archivos en el disco del servidor sin que nadie lo note.
  if (env.NODE_ENV === 'production' && env.STORAGE_DRIVER === undefined) {
    context.addIssue({
      code: 'custom',
      path: ['STORAGE_DRIVER'],
      message: 'Required in production (local or s3)',
    });
  }
  if (env.PORTALS_ENABLED && env.PORTALS_SECRET_KEY === undefined) {
    context.addIssue({
      code: 'custom',
      path: ['PORTALS_SECRET_KEY'],
      message: 'Required with PORTALS_ENABLED=true',
    });
  }
  const mercadoLibre = MERCADOLIBRE_APP.filter((key) => env[key] !== undefined);
  if (mercadoLibre.length > 0 && mercadoLibre.length < MERCADOLIBRE_APP.length) {
    for (const key of MERCADOLIBRE_APP.filter((k) => env[k] === undefined)) {
      context.addIssue({ code: 'custom', path: [key], message: 'Set all MERCADOLIBRE_* or none' });
    }
  }
  const zonaprop = ZONAPROP_API.filter((key) => env[key] !== undefined);
  if (zonaprop.length > 0 && zonaprop.length < ZONAPROP_API.length) {
    for (const key of ZONAPROP_API.filter((k) => env[k] === undefined)) {
      context.addIssue({ code: 'custom', path: [key], message: 'Set all ZONAPROP_* or none' });
    }
  }
  if ((env.WEB_REVALIDATE_URL === undefined) !== (env.WEB_REVALIDATE_SECRET === undefined)) {
    const missing = env.WEB_REVALIDATE_URL ? 'WEB_REVALIDATE_SECRET' : 'WEB_REVALIDATE_URL';
    context.addIssue({
      code: 'custom',
      path: [missing],
      message: 'Set both WEB_REVALIDATE_* or none',
    });
  }
  if ((env.MCP_API_TOKEN === undefined) !== (env.MCP_ACTOR_USER_ID === undefined)) {
    const missing = env.MCP_API_TOKEN ? 'MCP_ACTOR_USER_ID' : 'MCP_API_TOKEN';
    context.addIssue({ code: 'custom', path: [missing], message: 'Set both MCP_* or none' });
  }
  if (env.STORAGE_DRIVER !== 's3') return;
  for (const key of S3_REQUIRED) {
    if (env[key] === undefined) {
      context.addIssue({ code: 'custom', path: [key], message: 'Required with STORAGE_DRIVER=s3' });
    }
  }
});

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | undefined;

export function getEnv(): Env {
  if (cached) return cached;

  const source = Object.fromEntries(
    Object.entries(process.env).filter(([, value]) => value !== undefined && value.trim() !== ''),
  );
  const parsed = ValidatedEnvSchema.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Invalid environment variables:\n${z.prettifyError(parsed.error)}`);
  }

  cached = parsed.data;
  return cached;
}

/** Solo el entorno de ejecución, sin exigir el resto de las variables (ej. rutas de desarrollo). */
export function getNodeEnv(): Env['NODE_ENV'] {
  return EnvSchema.shape.NODE_ENV.parse(process.env.NODE_ENV);
}

/** Para el logger: no exige el resto de las variables (un error de configuración también se loguea). */
export function getLogLevel(): Env['LOG_LEVEL'] {
  return EnvSchema.shape.LOG_LEVEL.catch('info').parse(process.env.LOG_LEVEL);
}

/** Si se muestran las reglas de asignación de consultas (#48). */
export function inquiryRulesEnabled(): boolean {
  return getEnv().INQUIRY_RULES_ENABLED;
}

/** Si se muestra y se usa la derivación por chances de los emprendimientos (#7). */
export function developmentChancesEnabled(): boolean {
  return getEnv().DEVELOPMENT_CHANCES_ENABLED;
}

/** Funciones de "Mi empresa" que se prenden por entorno (#50). */
export interface CompanyFeatures {
  readonly watermark: boolean;
  readonly referenceCodes: boolean;
  readonly teams: boolean;
  readonly customAttributes: boolean;
}

export function companyFeatures(): CompanyFeatures {
  const env = getEnv();
  return {
    watermark: env.WATERMARK_ENABLED,
    referenceCodes: env.REFERENCE_CODES_ENABLED,
    teams: env.TEAMS_ENABLED,
    customAttributes: env.CUSTOM_ATTRIBUTES_ENABLED,
  };
}

/** Si la descripción de la ficha ofrece "Completar con IA" (#268): hace falta la clave de OpenAI. */
export function aiDescriptionEnabled(): boolean {
  return getEnv().OPENAI_API_KEY !== undefined;
}

/** Si la ficha muestra la comisión, los tasadores, el mantenimiento y las llaves (#268). */
export function propertyInternalExtrasEnabled(): boolean {
  return getEnv().PROPERTY_INTERNAL_EXTRAS_ENABLED;
}

/** Si se pueden cargar recorridos 360 en la Multimedia de las fichas. */
export function tours360Enabled(): boolean {
  return getEnv().TOURS_360_ENABLED;
}

/** Si se muestra la difusión en portales (#14). */
export function portalsEnabled(): boolean {
  return getEnv().PORTALS_ENABLED;
}

/** La app de MercadoLibre, o `undefined` si no está configurada. */
export function mercadoLibreApp(env: Env) {
  const {
    MERCADOLIBRE_CLIENT_ID: clientId,
    MERCADOLIBRE_CLIENT_SECRET: clientSecret,
    MERCADOLIBRE_REDIRECT_URI: redirectUri,
  } = env;
  if (clientId === undefined || clientSecret === undefined || redirectUri === undefined) {
    return undefined;
  }
  return { clientId, clientSecret, redirectUri };
}

/** Las credenciales de integrador de Zonaprop, o `undefined` si no están configuradas. */
export function zonapropApi(env: Env) {
  const {
    ZONAPROP_API_URL: baseUrl,
    ZONAPROP_CLIENT_ID: clientId,
    ZONAPROP_CLIENT_SECRET: clientSecret,
  } = env;
  if (baseUrl === undefined || clientId === undefined || clientSecret === undefined) {
    return undefined;
  }
  return { baseUrl, clientId, clientSecret };
}

/** El header con que Zonaprop autoriza sus avisos de contactos. */
export const ZONAPROP_CALLBACK_HEADER = 'x-norde-token';

/** A dónde avisa Zonaprop que llegó un contacto, o `undefined` sin token configurado. */
export function zonapropCallbackTarget(env: Env) {
  if (env.ZONAPROP_CALLBACK_TOKEN === undefined) return undefined;
  return {
    url: new URL('/api/webhooks/portals/zonaprop', env.BETTER_AUTH_URL).toString(),
    headerName: ZONAPROP_CALLBACK_HEADER,
    headerValue: env.ZONAPROP_CALLBACK_TOKEN,
  };
}

/** Si se pueden traer las propiedades desde la API de Tokko (hay una API key). */
export function tokkoApiEnabled(): boolean {
  return getEnv().TOKKO_API_KEY !== undefined;
}

/** Runtime de Next.js donde corre el código (`instrumentation.ts` se carga en los dos). */
export function isNodeRuntime(): boolean {
  return process.env.NEXT_RUNTIME === 'nodejs';
}

/** `next build` también carga `instrumentation.ts`: ahí no hay base ni procesos que arrancar. */
export function isBuildPhase(): boolean {
  return process.env.NEXT_PHASE === 'phase-production-build';
}
