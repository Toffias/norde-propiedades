// Reglas del diagnóstico del sistema (ADR 0060): qué se muestra de un error técnico.

/** Lo que se muestra de un error: alcanza para entenderlo sin traer un stack entero. */
export const MAX_DIAGNOSTIC_TEXT_LENGTH = 1000;

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
/**
 * Siete dígitos o más, con espacios o guiones en el medio: un teléfono o un documento. Suelto: no
 * pegado a letras ni guiones, para no tocar los tramos de un UUID.
 */
const LONG_NUMBER = /(?<![\w.-])\+?\d(?:[\s-]?\d){6,}(?!\w)/g;
/** Una fecha ISO (`2026-12-10`) también tiene ocho dígitos con guiones: se deja. */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Un error técnico listo para mostrar: sin emails ni números largos (teléfonos, DNI; Ley 25.326) y
 * recortado, para no traer un stack entero.
 */
export function redactDiagnosticText(
  text: string,
  maxLength: number = MAX_DIAGNOSTIC_TEXT_LENGTH,
): string {
  const redacted = text
    .replace(EMAIL, '[email]')
    .replace(LONG_NUMBER, (match) => (ISO_DATE.test(match) ? match : '[número]'))
    .trim();
  if (redacted.length <= maxLength) return redacted;
  return `${redacted.slice(0, maxLength)}…`;
}
