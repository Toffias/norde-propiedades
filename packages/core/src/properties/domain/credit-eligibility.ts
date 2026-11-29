// Cuándo una propiedad publicada es "apta crédito" para el buscador público y el agente de IA.

const MENTIONS = ['apto cred', 'apta cred', 'apto para cred', 'apta para cred'];
const NEGATIONS = ['no ', 'no es ', 'no seria ', 'no sería '];

/**
 * Cómo lo publica Norde en el título del aviso ("APTO CRÉDITO", "Apta para crédito"), en
 * minúsculas y sin acentos. Las propiedades importadas de Tokko no traen el dato marcado: lo dice
 * solo el título, así que un filtro que mirara solo el dato las dejaría afuera. Un título que lo
 * niega ("NO APTO CRÉDITO") no cuenta, aunque también contenga la mención.
 */
export const CREDIT_ELIGIBLE_TITLE = {
  mentions: MENTIONS,
  denials: NEGATIONS.flatMap((negation) =>
    MENTIONS.map((mention) => normalizeTitle(`${negation}${mention}`)),
  ),
} as const;

export type CreditEligibleTitle = typeof CREDIT_ELIGIBLE_TITLE;

/** Apta crédito: tiene el dato marcado o el título lo publica sin negarlo. */
export function isCreditEligible(property: {
  readonly creditEligible: boolean;
  readonly title: string;
}): boolean {
  if (property.creditEligible) return true;
  const title = normalizeTitle(property.title);
  return (
    CREDIT_ELIGIBLE_TITLE.mentions.some((term) => title.includes(term)) &&
    !CREDIT_ELIGIBLE_TITLE.denials.some((term) => title.includes(term))
  );
}

/** Minúsculas, sin acentos y con espacios simples: como `search_text` en la base. */
function normalizeTitle(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ');
}
