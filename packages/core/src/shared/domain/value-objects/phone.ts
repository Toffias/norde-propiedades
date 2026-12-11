import { parsePhoneNumberFromString } from 'libphonenumber-js';

import { err, ok, type Result } from '../result';

/**
 * Un número de Argentina en partes, como lo piden los portales: el código de área sin el 0 (`11`,
 * `351`, `2320`), el número sin el área ni el 15, y si es un celular (lleva el 9 después del 54).
 */
export interface ArgentinePhoneParts {
  readonly mobile: boolean;
  readonly areaCode: string;
  readonly number: string;
}

export interface InvalidPhoneError {
  readonly type: 'InvalidPhone';
}

/** Teléfono normalizado a E.164. Si existe, es válido. */
export class Phone {
  private constructor(
    /** Formato E.164, ej. `+5491166899124`. */
    readonly e164: string,
    /**
     * Clave para deduplicar clientes. En Argentina el mismo celular se escribe con o sin
     * el 9 de móvil ("+54 9 11 …" en WhatsApp, "11 …" en un formulario): la clave lo ignora.
     */
    readonly matchKey: string,
  ) {}

  /** Acepta formato internacional o nacional argentino ("011 15 …", "11 …"). */
  static create(raw: string): Result<Phone, InvalidPhoneError> {
    const parsed = parsePhoneNumberFromString(raw.trim(), 'AR');
    if (!parsed?.isValid()) return err({ type: 'InvalidPhone' });

    const national = parsed.nationalNumber;
    const isArgentineMobile =
      parsed.countryCallingCode === '54' && national.length === 11 && national.startsWith('9');
    const matchKey = isArgentineMobile ? `+54${national.slice(1)}` : parsed.number;

    return ok(new Phone(parsed.number, matchKey));
  }

  /**
   * Las partes de un número de Argentina en E.164. El área sale del plan de numeración (el formato
   * nacional la separa: `0351 15-555-1234`). Un número inválido o de otro país es `undefined`.
   */
  static argentineParts(e164: string): ArgentinePhoneParts | undefined {
    const parsed = parsePhoneNumberFromString(e164.trim());
    if (!parsed?.isValid() || parsed.countryCallingCode !== '54') return undefined;
    const national = parsed.nationalNumber;
    const mobile = national.startsWith('9');
    const local = mobile ? national.slice(1) : national;
    const areaCode = /^0(\d+)\s/.exec(parsed.formatNational())?.[1];
    if (areaCode === undefined || !local.startsWith(areaCode)) return undefined;
    return { mobile, areaCode, number: local.slice(areaCode.length) };
  }

  /** Mismo número de contacto, aunque esté escrito con o sin el 9 de móvil. */
  sameContactAs(other: Phone): boolean {
    return this.matchKey === other.matchKey;
  }
}
