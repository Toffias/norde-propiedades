import {
  canSignIn,
  twoFactorChangeEmail,
  twoFactorCodeEmail,
  USER_STATUSES,
  type TwoFactorChange,
  type TwoFactorMethod,
} from '@norde/core/identity';
import type { Mailer } from '@norde/core/settings';
import { Actor, auditAction, type AuditLog, type IdGenerator } from '@norde/core/shared';
import { betterAuth, type BetterAuthPlugin } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware, getSessionFromCtx, isAPIError } from 'better-auth/api';
import { twoFactor } from 'better-auth/plugins/two-factor';
import { and, eq, ne } from 'drizzle-orm';
import { z } from 'zod';

import type { DbExecutor } from '../db/executor';
import { accounts, sessions, twoFactors, users, verifications } from '../db/schema';
import type { InfraLogger } from '../shared/logger';

// Autenticación del panel con Better Auth: email y contraseña, sesiones en la base (tablas de
// `identity`). El alta pública está deshabilitada: los usuarios los crea un administrador (#3) o
// el script de setup. Los ingresos, ingresos fallidos y salidas se auditan acá porque no pasan
// por un caso de uso (CLAUDE.md, "Auditoría e historial de cambios").
//
// Verificación en dos pasos (#113, ADR 0063): plugin `twoFactor`, con app autenticadora (TOTP) y
// códigos de respaldo, o con un código por email. Con el segundo factor activo, la contraseña
// correcta no da sesión: devuelve `twoFactorRedirect` y la sesión se crea al verificar el código.
// Activarla, desactivarla, regenerar los códigos y cada código (bien o mal) al ingresar se auditan.
//
// Reglas propias sobre el plugin (`twoFactorPolicy`):
// - Cada usuario usa un solo método: el código por email no sirve si tiene la app.
// - El código por email se activa verificando uno (prueba que el email llega), nunca directo.
// - Para desactivarla o regenerar los códigos hace falta el código vigente, verificado hace poco
//   desde la sesión, además de la contraseña. Cambiar de método es desactivar y configurar el otro.
// - Cada cambio se avisa por email y cierra las otras sesiones del usuario.

export interface AuthOptions {
  readonly db: DbExecutor;
  /** Secreto para firmar las cookies (32 caracteres o más). */
  readonly secret: string;
  /** URL pública del panel (`https://gestion.norde.com.ar`). */
  readonly baseUrl: string;
  readonly ids: IdGenerator;
  readonly audit: AuditLog;
  readonly logger: InfraLogger;
  /** Plugins del framework, por ejemplo `nextCookies()` para las Server Actions de Next.js. */
  readonly plugins?: readonly BetterAuthPlugin[];
  /**
   * Detrás de Nginx: el IP de cada sesión sale del último valor de `X-Forwarded-For`, el que agrega
   * el proxy local. Sin proxy no se confía en ese header.
   */
  readonly trustProxy: boolean;
  /** El código por email y los avisos de cambios de la verificación en dos pasos. */
  readonly twoFactorEmail: TwoFactorEmailOptions;
}

export interface TwoFactorEmailOptions {
  readonly mailer: Mailer;
  /** Cuánto dura un código por email. */
  readonly codeMinutes: number;
  /** Intentos por código: cada uno se cuenta antes de comparar; agotados, hay que pedir otro. */
  readonly maxAttempts: number;
}

const SIGN_IN_PATH = '/sign-in/email';
const SIGN_OUT_PATH = '/sign-out';
const ENABLE_TWO_FACTOR_PATH = '/two-factor/enable';
const DISABLE_TWO_FACTOR_PATH = '/two-factor/disable';
const BACKUP_CODES_PATH = '/two-factor/generate-backup-codes';
const SEND_EMAIL_CODE_PATH = '/two-factor/send-otp';
/** Lo que cambia la verificación ya activa: pide el código vigente (`proofIdentifier`). */
const PROTECTED_CHANGE_PATHS: ReadonlySet<string> = new Set([
  DISABLE_TWO_FACTOR_PATH,
  BACKUP_CODES_PATH,
]);
/** Cuánto vale un código vigente verificado desde la sesión para hacer un cambio protegido. */
const PROOF_MS = 10 * 60_000;
/** Códigos incorrectos seguidos desde la sesión antes de frenar, y por cuánto tiempo. */
const MAX_PROOF_FAILURES = 5;
const PROOF_FAILURES_WINDOW_MS = 15 * 60_000;
const FROM_NAME = 'Norde Gestión';
/**
 * Rutas de Better Auth que el panel no usa: contraseña, nombre, email y baja pasan por los casos
 * de uso de `identity`, que auditan, chequean permisos y revocan sesiones.
 */
export const DISABLED_AUTH_PATHS = [
  '/change-password',
  '/update-user',
  '/change-email',
  '/delete-user',
  '/set-password',
] as const;
/** Cookie firmada del plugin con el desafío pendiente entre la contraseña y el código. */
const TWO_FACTOR_COOKIE = 'two_factor';
/** Nombre con el que aparece la cuenta en la app autenticadora. */
const TWO_FACTOR_ISSUER = 'Norde Gestión';
const AUTH_ACTOR = Actor.system('auth', []);
/** El proxy (Nginx) corre en el mismo servidor. */
const LOCAL_PROXIES = ['127.0.0.1/32', '::1/128'];
const Status = z.enum(USER_STATUSES);
const SignInBody = z.object({ email: z.string() });
const SessionUser = z.object({ user: z.object({ id: z.string() }) });
const SessionToken = z.object({ session: z.object({ token: z.string() }) });
const EnableBody = z.object({ method: z.string().optional() });

/** Con qué se verificó el segundo factor, tal como queda en la auditoría. */
type SecondFactor = 'totp' | 'backup-code' | 'email-code';

const SECOND_FACTOR_BY_PATH: Readonly<Partial<Record<string, SecondFactor>>> = {
  '/two-factor/verify-totp': 'totp',
  '/two-factor/verify-backup-code': 'backup-code',
  '/two-factor/verify-otp': 'email-code',
};

/** El método que queda activo al verificar el primer código de cada forma. */
const METHOD_BY_FACTOR: Readonly<Record<SecondFactor, TwoFactorMethod | undefined>> = {
  totp: 'app',
  'email-code': 'email',
  'backup-code': undefined,
};

function proofIdentifier(userId: string) {
  return `norde-2fa-proof-${userId}`;
}

function proofFailuresIdentifier(userId: string) {
  return `norde-2fa-proof-failures-${userId}`;
}

function rejected(status: 'BAD_REQUEST' | 'FORBIDDEN' | 'TOO_MANY_REQUESTS', code: string) {
  return APIError.from(status, { code, message: code });
}

/**
 * A quién corresponde la verificación de un código. Se resuelve antes de que el plugin consuma el
 * desafío: al ingresar (`signingIn`) sale de la cookie del desafío; al activar la verificación en
 * dos pasos, de la sesión abierta.
 */
interface PendingVerification {
  readonly userId: string;
  readonly signingIn: boolean;
  /** Ya tenía la verificación activa antes de este código (al activarla, todavía no). */
  readonly wasEnabled: boolean;
}

function userTarget(action: string, userId: string) {
  return { action, entityType: 'user', entityId: userId, clientIds: [] };
}

function errorCode(returned: unknown): string | undefined {
  return isAPIError(returned) ? (returned.body?.code ?? 'UNKNOWN') : undefined;
}

export function createAuth(options: AuthOptions) {
  const { db, audit, logger } = options;

  async function findUserByEmail(email: string) {
    const [user] = await db
      .select({ id: users.id, status: users.status })
      .from(users)
      .where(eq(users.email, email.trim().toLowerCase()))
      .limit(1);
    return user;
  }

  async function findStatus(userId: string) {
    const [user] = await db
      .select({ status: users.status })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return user && Status.parse(user.status);
  }

  async function isTwoFactorEnabled(userId: string) {
    const [user] = await db
      .select({ enabled: users.twoFactorEnabled })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return user?.enabled === true;
  }

  /** Tiene la app autenticadora configurada (su secreto ya verificado). */
  async function hasAppSecret(userId: string) {
    const [row] = await db
      .select({ id: twoFactors.id })
      .from(twoFactors)
      .where(and(eq(twoFactors.userId, userId), eq(twoFactors.verified, true)))
      .limit(1);
    return row !== undefined;
  }

  async function findContact(userId: string) {
    const [user] = await db
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return user;
  }

  /** Cierra todas las sesiones del usuario menos la que hizo el cambio. */
  async function revokeOtherSessions(userId: string, keepToken: string | undefined) {
    await db
      .delete(sessions)
      .where(
        keepToken === undefined
          ? eq(sessions.userId, userId)
          : and(eq(sessions.userId, userId), ne(sessions.token, keepToken)),
      );
  }

  /** Avisa por email de un cambio. Si no sale, queda en el log: el cambio ya se hizo. */
  async function notifyChange(
    userId: string,
    change: TwoFactorChange,
    method: TwoFactorMethod | undefined,
  ) {
    const user = await findContact(userId);
    if (!user) return;
    const email = twoFactorChangeEmail({ name: user.name, change, method, at: new Date() });
    const sent = await options.twoFactorEmail.mailer.send({
      to: user.email,
      fromName: FROM_NAME,
      ...email,
    });
    if (sent.isErr()) {
      logger.error({ userId, change, error: sent.error.type }, 'Two-factor change not notified');
    }
  }

  /**
   * Último ingreso, para el listado de usuarios: cuando el ingreso se completa (con el código, si
   * tiene segundo factor). No es un cambio de datos: no se audita como edición (el ingreso ya queda
   * como `user.signed-in`).
   */
  async function markSignedIn(userId: string, at: Date | undefined) {
    await db
      .update(users)
      .set({ lastLoginAt: at ?? new Date() })
      .where(eq(users.id, userId));
  }

  // Del `before` al `after` de un mismo request: Better Auth pasa el mismo objeto `context`.
  const pendingVerifications = new WeakMap<object, PendingVerification>();

  /** De quién es un pedido del segundo factor: la sesión abierta o el desafío del ingreso. */
  async function resolvePending(
    ctx: Parameters<Parameters<typeof createAuthMiddleware>[0]>[0],
  ): Promise<PendingVerification | undefined> {
    const current = await getSessionFromCtx(ctx);
    if (current) {
      return {
        userId: current.user.id,
        signingIn: false,
        wasEnabled: await isTwoFactorEnabled(current.user.id),
      };
    }
    const cookie = ctx.context.createAuthCookie(TWO_FACTOR_COOKIE);
    const challengeId = await ctx.getSignedCookie(cookie.name, ctx.context.secret);
    if (typeof challengeId !== 'string') return undefined;
    const challenge = await ctx.context.internalAdapter.findVerificationValue(challengeId);
    if (!challenge) return undefined;
    return { userId: challenge.value, signingIn: true, wasEnabled: true };
  }

  /** Un valor guardado en `verifications` que todavía no venció. */
  async function liveValue(
    ctx: Parameters<Parameters<typeof createAuthMiddleware>[0]>[0],
    identifier: string,
  ) {
    const found = await ctx.context.internalAdapter.findVerificationValue(identifier);
    return found && found.expiresAt.getTime() > Date.now() ? found : undefined;
  }

  // Va antes que todos: rechaza lo que las reglas de Norde no permiten antes de que el plugin
  // `twoFactor` haga nada (mandar un código, activar, desactivar).
  const twoFactorPolicy = {
    id: 'norde-two-factor-policy',
    hooks: {
      before: [
        {
          matcher: (ctx) =>
            ctx.path === SEND_EMAIL_CODE_PATH ||
            SECOND_FACTOR_BY_PATH[ctx.path ?? ''] !== undefined,
          handler: createAuthMiddleware(async (ctx) => {
            const pending = await resolvePending(ctx);
            if (!pending) return;
            pendingVerifications.set(ctx.context, pending);
            const emailCode =
              ctx.path === SEND_EMAIL_CODE_PATH || SECOND_FACTOR_BY_PATH[ctx.path] === 'email-code';
            // Un solo método por usuario: con la app, el email no es un atajo.
            if (emailCode && (await hasAppSecret(pending.userId))) {
              throw rejected('BAD_REQUEST', 'EMAIL_CODE_NOT_ENABLED');
            }
            // Desde la sesión, el plugin no limita los códigos de la app: se limitan acá.
            if (!pending.signingIn && pending.wasEnabled && ctx.path !== SEND_EMAIL_CODE_PATH) {
              const failures = await liveValue(ctx, proofFailuresIdentifier(pending.userId));
              if (failures && Number(failures.value) >= MAX_PROOF_FAILURES) {
                throw rejected('TOO_MANY_REQUESTS', 'TOO_MANY_ATTEMPTS');
              }
            }
          }),
        },
        {
          matcher: (ctx) => ctx.path === ENABLE_TWO_FACTOR_PATH,
          handler: createAuthMiddleware(async (ctx) => {
            const current = await getSessionFromCtx(ctx);
            if (!current) return;
            // El código por email se activa verificando uno (`send-otp` + `verify-otp`).
            if (EnableBody.safeParse(ctx.body).data?.method === 'otp') {
              throw rejected('BAD_REQUEST', 'EMAIL_CODE_REQUIRED');
            }
            // Con la verificación activa no se configura otra encima: primero se desactiva.
            if (await isTwoFactorEnabled(current.user.id)) {
              throw rejected('BAD_REQUEST', 'TWO_FACTOR_ALREADY_ENABLED');
            }
          }),
        },
        {
          matcher: (ctx) => PROTECTED_CHANGE_PATHS.has(ctx.path ?? ''),
          handler: createAuthMiddleware(async (ctx) => {
            const current = await getSessionFromCtx(ctx);
            if (!current) return;
            if (!(await liveValue(ctx, proofIdentifier(current.user.id)))) {
              throw rejected('FORBIDDEN', 'TWO_FACTOR_CODE_REQUIRED');
            }
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;

  // Va después de `twoFactor`: los hooks `after` corren en el orden de los plugins (y los de
  // `options.hooks` antes que todos), y recién después del suyo se sabe si la contraseña correcta
  // dio sesión o quedó esperando el código.
  const auditPlugin = {
    id: 'norde-auth-audit',
    hooks: {
      after: [
        {
          matcher: (ctx) => ctx.path === SIGN_IN_PATH,
          handler: createAuthMiddleware(async (ctx) => {
            const returned: unknown = ctx.context.returned;

            if (!isAPIError(returned)) {
              // Sin sesión nueva falta el segundo factor: el ingreso se audita con el código.
              const userId = ctx.context.newSession?.user.id;
              if (userId === undefined) return;
              await audit.record(
                auditAction(Actor.user(userId, []), userTarget('user.signed-in', userId)),
              );
              await markSignedIn(userId, ctx.context.newSession?.session.createdAt);
              return;
            }

            // Ingreso fallido: se registra contra el usuario si el email existe. El email nunca se
            // guarda ni se loguea (puede ser de otra persona, o un error de tipeo con datos reales).
            const body = SignInBody.safeParse(ctx.body);
            const user = body.success ? await findUserByEmail(body.data.email) : undefined;
            if (!user) {
              logger.warn({ code: returned.body?.code }, 'Sign-in failed for an unknown email');
              return;
            }
            await audit.record(
              auditAction(AUTH_ACTOR, userTarget('user.sign-in-failed', user.id), {
                reason: { before: null, after: returned.body?.code ?? 'UNKNOWN' },
              }),
            );
          }),
        },
        {
          matcher: (ctx) => SECOND_FACTOR_BY_PATH[ctx.path ?? ''] !== undefined,
          handler: createAuthMiddleware(async (ctx) => {
            const factor = SECOND_FACTOR_BY_PATH[ctx.path];
            if (factor === undefined) return;
            const failure = errorCode(ctx.context.returned);
            const pending = pendingVerifications.get(ctx.context);
            if (!pending) {
              // Desafío vencido o cookie inválida: no hay a quién atribuirlo.
              logger.warn({ code: failure }, 'Two-factor verification without a known user');
              return;
            }

            if (pending.signingIn) {
              if (failure === undefined) {
                await markSignedIn(pending.userId, ctx.context.newSession?.session.createdAt);
              }
              await audit.record(
                failure === undefined
                  ? auditAction(
                      Actor.user(pending.userId, []),
                      userTarget('user.signed-in', pending.userId),
                      { secondFactor: { before: null, after: factor } },
                    )
                  : auditAction(AUTH_ACTOR, userTarget('user.sign-in-failed', pending.userId), {
                      reason: { before: null, after: failure },
                      secondFactor: { before: null, after: factor },
                    }),
              );
              return;
            }
            const { userId } = pending;
            if (pending.wasEnabled) {
              // Con la sesión abierta y la verificación activa, el código vigente habilita por un
              // rato los cambios protegidos. Los errores se cuentan para frenar a quien prueba.
              const failures = proofFailuresIdentifier(userId);
              if (failure === undefined) {
                await ctx.context.internalAdapter.deleteVerificationByIdentifier(failures);
                await ctx.context.internalAdapter.deleteVerificationByIdentifier(
                  proofIdentifier(userId),
                );
                await ctx.context.internalAdapter.createVerificationValue({
                  identifier: proofIdentifier(userId),
                  value: userId,
                  expiresAt: new Date(Date.now() + PROOF_MS),
                });
                return;
              }
              const previous = await liveValue(ctx, failures);
              await ctx.context.internalAdapter.deleteVerificationByIdentifier(failures);
              await ctx.context.internalAdapter.createVerificationValue({
                identifier: failures,
                value: String(Number(previous?.value ?? 0) + 1),
                expiresAt: previous?.expiresAt ?? new Date(Date.now() + PROOF_FAILURES_WINDOW_MS),
              });
              return;
            }
            // Con la sesión abierta, el primer código correcto activa la verificación.
            if (failure !== undefined) return;
            const method = METHOD_BY_FACTOR[factor];
            await audit.record(
              auditAction(
                Actor.user(userId, []),
                userTarget('user.two-factor-enabled', userId),
                method === undefined ? {} : { method: { before: null, after: method } },
              ),
            );
            await revokeOtherSessions(userId, ctx.context.newSession?.session.token);
            await notifyChange(userId, 'enabled', method);
          }),
        },
        {
          matcher: (ctx) => ctx.path === DISABLE_TWO_FACTOR_PATH || ctx.path === BACKUP_CODES_PATH,
          handler: createAuthMiddleware(async (ctx) => {
            if (errorCode(ctx.context.returned) !== undefined) return;
            const current = SessionUser.safeParse(ctx.context.session);
            if (!current.success) return;
            const userId = current.data.user.id;
            const disabled = ctx.path === DISABLE_TWO_FACTOR_PATH;
            const action = disabled
              ? 'user.two-factor-disabled'
              : 'user.two-factor-backup-codes-regenerated';
            await audit.record(auditAction(Actor.user(userId, []), userTarget(action, userId)));
            // El código vigente sirvió para este cambio: el próximo pide otro.
            await ctx.context.internalAdapter.deleteVerificationByIdentifier(
              proofIdentifier(userId),
            );
            // Al desactivar, el plugin crea una sesión nueva y borra la del pedido.
            const keep = disabled
              ? ctx.context.newSession?.session.token
              : SessionToken.safeParse(ctx.context.session).data?.session.token;
            await revokeOtherSessions(userId, keep);
            await notifyChange(
              userId,
              disabled ? 'disabled' : 'backup-codes-regenerated',
              disabled ? undefined : 'app',
            );
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;

  return betterAuth({
    secret: options.secret,
    baseURL: options.baseUrl,
    database: drizzleAdapter(db, {
      provider: 'pg',
      usePlural: true,
      schema: { users, sessions, accounts, verifications, twoFactors },
    }),
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 10 },
    disabledPaths: [...DISABLED_AUTH_PATHS],
    // Better Auth no da de alta usuarios (lo hace `CreateUser`), pero valida que conoce toda
    // columna obligatoria de `users`.
    user: { additionalFields: { branchId: { type: 'string', required: true, input: false } } },
    advanced: {
      database: { generateId: () => options.ids.next() },
      // Nginx corre en el mismo servidor: se salta su IP y queda el del cliente.
      ipAddress: options.trustProxy
        ? { ipAddressHeaders: ['x-forwarded-for'], trustedProxies: LOCAL_PROXIES }
        : { disableIpTracking: true },
    },
    // El límite por IP lo pone el guard de la app antes de llegar acá (ADR 0063): el de Better
    // Auth no bloquea y, sin `trustedProxies`, ignoraba los pedidos con más de un IP reenviado.
    rateLimit: { enabled: false },
    databaseHooks: {
      session: {
        create: {
          // Un usuario suspendido no obtiene sesión aunque la contraseña sea correcta.
          before: async (session) => {
            const status = await findStatus(session.userId);
            return status !== undefined && canSignIn(status);
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== SIGN_OUT_PATH) return;
        // Después de salir ya no hay sesión: se lee antes.
        const current = await getSessionFromCtx(ctx);
        if (!current) return;
        const actor = Actor.user(current.user.id, []);
        await audit.record(auditAction(actor, userTarget('user.signed-out', current.user.id)));
      }),
    },
    plugins: [
      twoFactorPolicy,
      twoFactor({
        issuer: TWO_FACTOR_ISSUER,
        otpOptions: {
          // Se guarda solo el hash: con la base no se lee ningún código vigente.
          storeOTP: 'hashed',
          period: options.twoFactorEmail.codeMinutes,
          allowedAttempts: options.twoFactorEmail.maxAttempts,
          // El código va solo en el email: nunca a un log.
          sendOTP: async ({ user, otp }) => {
            const email = twoFactorCodeEmail({
              name: user.name,
              code: otp,
              validMinutes: options.twoFactorEmail.codeMinutes,
            });
            const sent = await options.twoFactorEmail.mailer.send({
              to: user.email,
              fromName: FROM_NAME,
              ...email,
            });
            if (sent.isErr()) {
              logger.error(
                { userId: user.id, error: sent.error.type },
                'Two-factor email code not sent',
              );
            }
          },
        },
      }),
      auditPlugin,
      // `nextCookies` y otros del framework van últimos.
      ...(options.plugins ?? []),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

/** Lee la sesión de un request: solo el ID del usuario, el resto lo arma el core. */
export class BetterAuthSessionReader {
  constructor(private readonly auth: Auth) {}

  async currentUserId(headers: Headers): Promise<string | undefined> {
    const session = await this.auth.api.getSession({ headers });
    return session?.user.id;
  }

  async currentSessionId(headers: Headers): Promise<string | undefined> {
    const session = await this.auth.api.getSession({ headers });
    return session?.session.id;
  }
}
