// Montos escritos en un campo: se muestran con puntos de miles ("200.000", "1.500,5") mientras el
// valor del formulario queda sin puntos ("200000", "1500,5"), como lo validan los contracts.

/** Hasta dos decimales después de la coma. */
const MAX_DECIMALS = 2;

/**
 * Lo que escribió el usuario → monto sin puntos de miles. Los puntos se toman como separador de
 * miles y se descartan; la primera coma separa los decimales (hasta dos). Cualquier otro carácter
 * se ignora.
 */
export function parseAmountInput(text: string): string {
  let units = '';
  let decimals: string | undefined;
  for (const char of text) {
    if (char >= '0' && char <= '9') {
      if (decimals === undefined) units += char;
      else if (decimals.length < MAX_DECIMALS) decimals += char;
    } else if (char === ',' && decimals === undefined) {
      decimals = '';
    }
  }
  // Sin ceros a la izquierda ("007" → "7"), salvo un cero solo antes de la coma ("0,5").
  units = units.replace(/^0+(?=\d)/, '');
  if (decimals === undefined) return units;
  return `${units === '' ? '0' : units},${decimals}`;
}

/** Monto sin puntos ("200000", "1500.5" o "1500,5") → como se muestra ("200.000", "1.500,5"). */
export function formatAmountInput(value: string): string {
  const [units = '', decimals] = value.replace('.', ',').split(',');
  const grouped = units.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return decimals === undefined ? grouped : `${grouped},${decimals}`;
}

/**
 * Dónde queda el cursor en el texto formateado: después de la misma cantidad de dígitos (y coma)
 * que tenía antes, para que agregar un punto de miles no lo corra.
 */
export function caretAfterFormat(typed: string, caret: number, formatted: string): number {
  const significant = (char: string) => (char >= '0' && char <= '9') || char === ',';
  let wanted = 0;
  for (const char of typed.slice(0, caret)) if (significant(char)) wanted += 1;
  if (wanted === 0) return 0;
  let seen = 0;
  for (let index = 0; index < formatted.length; index += 1) {
    const char = formatted.charAt(index);
    if (significant(char)) seen += 1;
    if (seen === wanted) return index + 1;
  }
  return formatted.length;
}
