import { RecordingMailer } from '@norde/core/settings/testing';
import { FixedClock } from '@norde/core/shared/testing';
import { hashPassword } from 'better-auth/crypto';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { insertTestBranch, useTestDatabase } from '../../test/database';
import { accounts, auditLog, sessions, twoFactors, users, verifications } from '../db/schema';
import { DrizzleAuditLog } from '../shared/drizzle-audit-log';
import type { InfraLogger } from '../shared/logger';
import { UuidV7IdGenerator } from '../shared/uuid-v7-id-generator';

import { createAuth } from './better-auth';
import { DrizzleCredentialStore } from './drizzle-identity-ports';

const db = useTestDatabase();
const ids = new UuidV7IdGenerator();
const clock = new FixedClock('2026-10-01T12:00:00Z');
const now = clock.now();
// Valores de prueba, solo para la base `_test`: no son secretos.
const PASSWORD = 'clave-de-prueba-123'; // gitleaks:allow
const WRONG_PASSWORD = 'otra-clave-123'; // gitleaks:allow
const EMAIL = 'camila@norde.com.ar';

const logger: InfraLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

const mailer = new RecordingMailer();

const auth = createAuth({
  db,
  secret: 'secreto-de-tests-de-integracion-0123456789', // gitleaks:allow
  baseUrl: 'http://localhost:3001',
  ids,
  audit: new DrizzleAuditLog(db, ids, clock),
  logger,
  trustProxy: false,
  twoFactorEmail: { mailer, codeMinutes: 10, maxAttempts: 3 },
});

async function insertUser() {
  const id = ids.next();
  await db.insert(users).values({
    id,
    email: EMAIL,
    name: 'Camila Pérez',
    branchId: await insertTestBranch(db),
    createdAt: now,
    updatedAt: now,
    createdBy: 'system:import',
    updatedBy: 'system:import',
  });
  await db.insert(accounts).values({
    id: ids.next(),
    userId: id,
    accountId: id,
    providerId: 'credential',
    password: await hashPassword(PASSWORD),
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

/** Las cookies que manda el navegador después de una respuesta (`name=value`, sin atributos). */
function cookiesFrom(headers: Headers): Headers {
  const pairs = headers
    .getSetCookie()
    .map((cookie) => cookie.split(';')[0] ?? '')
    .filter((pair) => !pair.endsWith('='));
  return new Headers({ cookie: pairs.join('; ') });
}

async function signIn() {
  return auth.api.signInEmail({
    body: { email: EMAIL, password: PASSWORD },
    headers: new Headers(),
    returnHeaders: true,
  });
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** El URI lleva el secreto en base32; `generateTOTP` lo quiere como texto. */
function decodeBase32(encoded: string): string {
  let bits = '';
  for (const char of encoded.replace(/=+$/, '')) {
    bits += BASE32.indexOf(char).toString(2).padStart(5, '0');
  }
  const bytes = bits.match(/.{8}/g) ?? [];
  return String.fromCharCode(...bytes.map((byte) => parseInt(byte, 2)));
}

async function codeFor(totpUri: string) {
  const secret = decodeBase32(new URL(totpUri).searchParams.get('secret') ?? '');
  const { code } = await auth.api.generateTOTP({ body: { secret } });
  return code;
}

/** Primer paso de la activación: el QR (URI) y los códigos de respaldo. */
async function startSetup(session: Headers) {
  const setup = await auth.api.enableTwoFactor({ body: { password: PASSWORD }, headers: session });
  if (setup.method !== 'totp') throw new Error('Expected a TOTP setup');
  return setup;
}

/** Ingresa, activa la verificación en dos pasos y devuelve la sesión y lo que vio el usuario. */
async function enableTwoFactor() {
  const signedIn = await signIn();
  const { totpURI: totpUri, backupCodes } = await startSetup(cookiesFrom(signedIn.headers));
  const verified = await auth.api.verifyTOTP({
    body: { code: await codeFor(totpUri) },
    headers: cookiesFrom(signedIn.headers),
    returnHeaders: true,
  });
  return { session: cookiesFrom(verified.headers), totpUri, backupCodes };
}

/** Verifica el código vigente desde la sesión: habilita un cambio protegido por un rato. */
async function proveCode(session: Headers, totpUri: string) {
  await auth.api.verifyTOTP({ body: { code: await codeFor(totpUri) }, headers: session });
}

/** El último código por email que recibió la persona (el asunto lo trae). */
function lastEmailCode(): string {
  const subject = mailer.sent.at(-1)?.subject ?? '';
  return /(\d{6})$/.exec(subject)?.[1] ?? '';
}

/** Ingresa y activa el código por email: verificando uno que llegó a su casilla. */
async function enableEmailCode() {
  const signedIn = await signIn();
  const session = cookiesFrom(signedIn.headers);
  await auth.api.sendTwoFactorOTP({ body: {}, headers: session });
  const verified = await auth.api.verifyTwoFactorOTP({
    body: { code: lastEmailCode() },
    headers: session,
    returnHeaders: true,
  });
  return { session: cookiesFrom(verified.headers) };
}

function auditActions(userId: string) {
  return db
    .select({ action: auditLog.action, actorId: auditLog.actorId, changes: auditLog.changes })
    .from(auditLog)
    .where(eq(auditLog.entityId, userId))
    .orderBy(auditLog.occurredAt);
}

async function twoFactorEnabled(userId: string) {
  const [user] = await db
    .select({ enabled: users.twoFactorEnabled })
    .from(users)
    .where(eq(users.id, userId));
  return user?.enabled;
}

describe('Two-factor authentication', () => {
  it('is enabled only after the first code from the app, and audits it', async () => {
    const userId = await insertUser();
    const signedIn = await signIn();

    const setup = await startSetup(cookiesFrom(signedIn.headers));
    expect(setup.backupCodes).toHaveLength(10);
    expect(setup.totpURI).toContain('Norde%20Gesti%C3%B3n');
    expect(await twoFactorEnabled(userId)).toBe(false);

    await auth.api.verifyTOTP({
      body: { code: await codeFor(setup.totpURI) },
      headers: cookiesFrom(signedIn.headers),
    });

    expect(await twoFactorEnabled(userId)).toBe(true);
    expect((await auditActions(userId)).map((entry) => entry.action)).toEqual([
      'user.signed-in',
      'user.two-factor-enabled',
    ]);
  });

  it('does not enable it with a wrong password', async () => {
    const userId = await insertUser();
    const signedIn = await signIn();

    await expect(
      auth.api.enableTwoFactor({
        body: { password: WRONG_PASSWORD },
        headers: cookiesFrom(signedIn.headers),
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(await db.select().from(twoFactors).where(eq(twoFactors.userId, userId))).toEqual([]);
  });

  it('asks for the code after the password and audits the sign-in only with it', async () => {
    const userId = await insertUser();
    const { totpUri } = await enableTwoFactor();
    // `audit_log` es solo de inserción (trigger de 0063): se vacía con TRUNCATE.
    await db.execute(sql`truncate core.audit_log`);
    await db.delete(sessions);

    await db.update(users).set({ lastLoginAt: null }).where(eq(users.id, userId));

    const challenge = await signIn();
    expect(challenge.response).toMatchObject({ twoFactorRedirect: true });
    expect(await db.select().from(sessions)).toEqual([]);
    // Con la contraseña sola todavía no ingresó.
    const lastLogin = async () =>
      (await db.select({ at: users.lastLoginAt }).from(users).where(eq(users.id, userId)))[0]?.at;
    expect(await lastLogin()).toBeNull();

    await expect(
      auth.api.verifyTOTP({ body: { code: '000000' }, headers: cookiesFrom(challenge.headers) }),
    ).rejects.toMatchObject({ statusCode: 401 });
    await auth.api.verifyTOTP({
      body: { code: await codeFor(totpUri) },
      headers: cookiesFrom(challenge.headers),
    });

    expect(await db.select().from(sessions)).toHaveLength(1);
    expect(await lastLogin()).toBeInstanceOf(Date);
    expect(await auditActions(userId)).toEqual([
      {
        action: 'user.sign-in-failed',
        actorId: 'system:auth',
        changes: {
          reason: { before: null, after: 'INVALID_CODE' },
          secondFactor: { before: null, after: 'totp' },
        },
      },
      {
        action: 'user.signed-in',
        actorId: userId,
        changes: { secondFactor: { before: null, after: 'totp' } },
      },
    ]);
  });

  it('signs in with a backup code, only once', async () => {
    const userId = await insertUser();
    const { backupCodes } = await enableTwoFactor();
    const code = backupCodes[0] ?? '';
    // `audit_log` es solo de inserción (trigger de 0063): se vacía con TRUNCATE.
    await db.execute(sql`truncate core.audit_log`);

    const first = await signIn();
    await auth.api.verifyBackupCode({ body: { code }, headers: cookiesFrom(first.headers) });
    const second = await signIn();
    await expect(
      auth.api.verifyBackupCode({ body: { code }, headers: cookiesFrom(second.headers) }),
    ).rejects.toMatchObject({ statusCode: 401 });

    expect(await auditActions(userId)).toEqual([
      {
        action: 'user.signed-in',
        actorId: userId,
        changes: { secondFactor: { before: null, after: 'backup-code' } },
      },
      {
        action: 'user.sign-in-failed',
        actorId: 'system:auth',
        changes: {
          reason: { before: null, after: 'INVALID_BACKUP_CODE' },
          secondFactor: { before: null, after: 'backup-code' },
        },
      },
    ]);
  });

  it('regenerates the backup codes and audits it', async () => {
    const userId = await insertUser();
    const { session, backupCodes, totpUri } = await enableTwoFactor();
    await proveCode(session, totpUri);

    const regenerated = await auth.api.generateBackupCodes({
      body: { password: PASSWORD },
      headers: session,
    });

    expect(regenerated.backupCodes).toHaveLength(10);
    expect(regenerated.backupCodes).not.toContain(backupCodes[0]);
    expect((await auditActions(userId)).at(-1)?.action).toBe(
      'user.two-factor-backup-codes-regenerated',
    );
  });

  it('is disabled with the password and the current code, and audits it', async () => {
    const userId = await insertUser();
    const { session, totpUri } = await enableTwoFactor();
    await proveCode(session, totpUri);

    await auth.api.disableTwoFactor({ body: { password: PASSWORD }, headers: session });

    expect(await twoFactorEnabled(userId)).toBe(false);
    expect(await db.select().from(twoFactors).where(eq(twoFactors.userId, userId))).toEqual([]);
    expect((await auditActions(userId)).at(-1)?.action).toBe('user.two-factor-disabled');
    const signedIn = await signIn();
    expect(signedIn.response).toMatchObject({ user: { id: userId } });
  });

  it('is removed by an administrator through the credential store', async () => {
    const userId = await insertUser();
    await enableTwoFactor();
    const credentials = new DrizzleCredentialStore(db, ids, clock);
    expect(await credentials.hasTwoFactor(userId)).toBe(true);

    await credentials.removeTwoFactor(userId);

    expect(await credentials.hasTwoFactor(userId)).toBe(false);
    expect(await db.select().from(twoFactors).where(eq(twoFactors.userId, userId))).toEqual([]);
    const signedIn = await signIn();
    expect(signedIn.response).toMatchObject({ user: { id: userId } });
  });

  it('does not disable it nor regenerate the codes without the current code', async () => {
    const userId = await insertUser();
    const { session } = await enableTwoFactor();

    await expect(
      auth.api.disableTwoFactor({ body: { password: PASSWORD }, headers: session }),
    ).rejects.toMatchObject({ statusCode: 403, body: { code: 'TWO_FACTOR_CODE_REQUIRED' } });
    await expect(
      auth.api.generateBackupCodes({ body: { password: PASSWORD }, headers: session }),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(await twoFactorEnabled(userId)).toBe(true);
  });

  it('uses the current code for one change only', async () => {
    await insertUser();
    const { session, totpUri } = await enableTwoFactor();
    await proveCode(session, totpUri);

    await auth.api.generateBackupCodes({ body: { password: PASSWORD }, headers: session });

    await expect(
      auth.api.disableTwoFactor({ body: { password: PASSWORD }, headers: session }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('stops guessing the current code from the session after a few wrong ones', async () => {
    await insertUser();
    const { session } = await enableTwoFactor();
    for (let i = 0; i < 5; i++) {
      await expect(
        auth.api.verifyTOTP({ body: { code: '000000' }, headers: session }),
      ).rejects.toMatchObject({ statusCode: 401 });
    }

    await expect(
      auth.api.verifyTOTP({ body: { code: '000000' }, headers: session }),
    ).rejects.toMatchObject({ statusCode: 429, body: { code: 'TOO_MANY_ATTEMPTS' } });
  });

  it('notifies each change by email and closes the other sessions', async () => {
    const userId = await insertUser();
    const other = await signIn();
    mailer.sent.length = 0;

    const { session, totpUri } = await enableTwoFactor();
    expect(mailer.sent.map((email) => email.subject)).toEqual([
      'Activaste la verificación en dos pasos',
    ]);
    expect(mailer.sent[0]?.to).toBe(EMAIL);
    expect(await auth.api.getSession({ headers: cookiesFrom(other.headers) })).toBeNull();
    expect(await auth.api.getSession({ headers: session })).toMatchObject({ user: { id: userId } });

    await proveCode(session, totpUri);
    await auth.api.disableTwoFactor({
      body: { password: PASSWORD },
      headers: session,
      returnHeaders: true,
    });
    expect(mailer.sent.at(-1)?.subject).toBe('Desactivaste la verificación en dos pasos');
    expect(await db.select().from(sessions).where(eq(sessions.userId, userId))).toHaveLength(1);
  });

  it('does not set up a second method on top of the one it has', async () => {
    await insertUser();
    const { session } = await enableTwoFactor();

    await expect(
      auth.api.enableTwoFactor({ body: { password: PASSWORD }, headers: session }),
    ).rejects.toMatchObject({ body: { code: 'TWO_FACTOR_ALREADY_ENABLED' } });
  });
});

describe('Two-factor with an email code', () => {
  it('is enabled only by verifying a code that reached the inbox', async () => {
    const userId = await insertUser();
    const signedIn = await signIn();
    await expect(
      auth.api.enableTwoFactor({
        body: { password: PASSWORD, method: 'otp' },
        headers: cookiesFrom(signedIn.headers),
      }),
    ).rejects.toMatchObject({ body: { code: 'EMAIL_CODE_REQUIRED' } });
    expect(await twoFactorEnabled(userId)).toBe(false);

    await enableEmailCode();

    expect(await twoFactorEnabled(userId)).toBe(true);
    const enabled = (await auditActions(userId)).find(
      (entry) => entry.action === 'user.two-factor-enabled',
    );
    expect(enabled?.changes).toEqual({ method: { before: null, after: 'email' } });
  });

  it('signs in with the code sent by email, only once', async () => {
    const userId = await insertUser();
    await enableEmailCode();
    await db.delete(sessions);

    const challenge = await signIn();
    expect(challenge.response).toMatchObject({ twoFactorMethods: ['otp'] });
    await auth.api.sendTwoFactorOTP({ body: {}, headers: cookiesFrom(challenge.headers) });
    const code = lastEmailCode();
    expect(code).toMatch(/^\d{6}$/);
    expect(mailer.sent.at(-1)?.to).toBe(EMAIL);

    await auth.api.verifyTwoFactorOTP({ body: { code }, headers: cookiesFrom(challenge.headers) });
    expect(await db.select().from(sessions).where(eq(sessions.userId, userId))).toHaveLength(1);

    const again = await signIn();
    await expect(
      auth.api.verifyTwoFactorOTP({ body: { code }, headers: cookiesFrom(again.headers) }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('stores only a hash of the code', async () => {
    await insertUser();
    await enableEmailCode();
    const challenge = await signIn();
    await auth.api.sendTwoFactorOTP({ body: {}, headers: cookiesFrom(challenge.headers) });
    const code = lastEmailCode();

    const stored = await db.select({ value: verifications.value }).from(verifications);
    expect(stored.some((row) => row.value.includes(code))).toBe(false);
  });

  it('counts every attempt and asks for a new code after the limit', async () => {
    await insertUser();
    await enableEmailCode();
    const challenge = await signIn();
    const headers = cookiesFrom(challenge.headers);
    await auth.api.sendTwoFactorOTP({ body: {}, headers });
    const code = lastEmailCode();
    const wrong = code === '000000' ? '111111' : '000000';

    for (let i = 0; i < 3; i++) {
      await expect(
        auth.api.verifyTwoFactorOTP({ body: { code: wrong }, headers }),
      ).rejects.toMatchObject({ statusCode: 401 });
    }

    // Agotados los intentos, ni el código correcto sirve: hay que pedir otro.
    await expect(auth.api.verifyTwoFactorOTP({ body: { code }, headers })).rejects.toMatchObject({
      body: { code: 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE' },
    });
  });

  it('is not a shortcut for someone who uses the app', async () => {
    await insertUser();
    await enableTwoFactor();
    const challenge = await signIn();

    await expect(
      auth.api.sendTwoFactorOTP({ body: {}, headers: cookiesFrom(challenge.headers) }),
    ).rejects.toMatchObject({ body: { code: 'EMAIL_CODE_NOT_ENABLED' } });
  });

  it('is disabled with the current code sent by email', async () => {
    const userId = await insertUser();
    const { session } = await enableEmailCode();

    await auth.api.sendTwoFactorOTP({ body: {}, headers: session });
    await auth.api.verifyTwoFactorOTP({ body: { code: lastEmailCode() }, headers: session });
    await auth.api.disableTwoFactor({ body: { password: PASSWORD }, headers: session });

    expect(await twoFactorEnabled(userId)).toBe(false);
  });
});
