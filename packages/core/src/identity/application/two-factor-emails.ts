import type { TwoFactorMethod } from '../domain/two-factor';

// Los emails de la verificación en dos pasos (ADR 0063): el código para ingresar o confirmar un
// cambio, y el aviso de cada cambio, para que la persona se entere si no fue ella.

export interface TwoFactorEmail {
  readonly subject: string;
  readonly text: string;
}

export type TwoFactorChange = 'enabled' | 'disabled' | 'backup-codes-regenerated';

const METHOD_NAMES: Readonly<Record<TwoFactorMethod, string>> = {
  app: 'una app autenticadora',
  email: 'un código por email',
};

const DATE_TIME = new Intl.DateTimeFormat('es-AR', {
  timeZone: 'America/Argentina/Buenos_Aires',
  dateStyle: 'long',
  timeStyle: 'short',
});

/** El código del segundo paso. El texto no dice nada más que el código y cuánto dura. */
export function twoFactorCodeEmail(input: {
  readonly name: string;
  readonly code: string;
  readonly validMinutes: number;
}): TwoFactorEmail {
  return {
    subject: `Tu código de verificación: ${input.code}`,
    text: [
      `Hola, ${input.name}:`,
      '',
      `Tu código para el panel de Norde es ${input.code}.`,
      `Vence en ${input.validMinutes} minutos y sirve una sola vez.`,
      '',
      'Si no lo pediste, alguien conoce tu contraseña: cambiala y avisale a un administrador.',
    ].join('\n'),
  };
}

/** El aviso de que cambió la verificación en dos pasos de su cuenta. */
export function twoFactorChangeEmail(input: {
  readonly name: string;
  readonly change: TwoFactorChange;
  readonly method: TwoFactorMethod | undefined;
  readonly at: Date;
}): TwoFactorEmail {
  const when = DATE_TIME.format(input.at);
  const what: Record<TwoFactorChange, { subject: string; line: string }> = {
    enabled: {
      subject: 'Activaste la verificación en dos pasos',
      line: `Activaste la verificación en dos pasos con ${METHOD_NAMES[input.method ?? 'app']}.`,
    },
    disabled: {
      subject: 'Desactivaste la verificación en dos pasos',
      line: 'Desactivaste la verificación en dos pasos de tu cuenta.',
    },
    'backup-codes-regenerated': {
      subject: 'Generaste nuevos códigos de respaldo',
      line: 'Generaste nuevos códigos de respaldo: los anteriores ya no sirven.',
    },
  };
  const { subject, line } = what[input.change];
  return {
    subject,
    text: [
      `Hola, ${input.name}:`,
      '',
      `${line} (${when}).`,
      'Por seguridad, cerramos tus otras sesiones abiertas.',
      '',
      'Si no fuiste vos, cambiá tu contraseña y avisale a un administrador.',
    ].join('\n'),
  };
}
