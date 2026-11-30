// Las descripciones importadas de Tokko (y las que se pegan desde otros sitios) traen HTML
// (`<div>`, `<br>`, `<span style>`, `&nbsp;`). Los canales que no admiten formato (el sitio, los
// portales con texto plano, el agente) lo pasan a texto plano conservando los saltos de línea.

const DROPPED_ELEMENTS = /<(script|style|head|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const COMMENTS = /<!--[\s\S]*?-->/g;
const LINE_BREAK = /<br\b[^>]*>/gi;
const LIST_ITEM = /<li\b[^>]*>/gi;
const BLOCK_TAG = /<\/?(p|div|section|article|ul|ol|h[1-6]|tr|table|blockquote|pre|hr)\b[^>]*>/gi;
// Solo lo que arranca con una letra (o `/` + letra) es una etiqueta: "a < 5 cuadras" queda igual.
const ANY_TAG = /<\/?[a-z][^>]*>/gi;
const ENTITY = /&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi;

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  aacute: 'á',
  eacute: 'é',
  iacute: 'í',
  oacute: 'ó',
  uacute: 'ú',
  Aacute: 'Á',
  Eacute: 'É',
  Iacute: 'Í',
  Oacute: 'Ó',
  Uacute: 'Ú',
  ntilde: 'ñ',
  Ntilde: 'Ñ',
  uuml: 'ü',
  Uuml: 'Ü',
  iexcl: '¡',
  iquest: '¿',
  ordm: 'º',
  ordf: 'ª',
  deg: '°',
  sup2: '²',
  sup3: '³',
  middot: '·',
  bull: '•',
  hellip: '…',
  ndash: '–',
  mdash: '—',
  laquo: '«',
  raquo: '»',
  ldquo: '“',
  rdquo: '”',
  lsquo: '‘',
  rsquo: '’',
  euro: '€',
};

function decodeEntity(match: string, body: string): string {
  if (body.startsWith('#')) {
    const hex = body[1] === 'x' || body[1] === 'X';
    const code = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
    return Number.isInteger(code) && code > 0 && code <= 0x10ffff
      ? String.fromCodePoint(code)
      : match;
  }
  return NAMED_ENTITIES[body] ?? match;
}

/** Texto plano a partir de HTML: saca las etiquetas, decodifica entidades y conserva los párrafos. */
export function htmlToText(html: string): string {
  const text = html
    .replace(DROPPED_ELEMENTS, '')
    .replace(COMMENTS, '')
    .replace(LINE_BREAK, '\n')
    .replace(LIST_ITEM, '\n• ')
    .replace(BLOCK_TAG, '\n')
    .replace(ANY_TAG, '')
    .replace(ENTITY, decodeEntity);
  return text
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ---------- Texto con formato ----------

/**
 * Etiquetas que admite una descripción con formato (lo que arma el editor del panel y lo que trae
 * Tokko). `b` e `i` se normalizan a `strong` y `em`. El resto se descarta conservando su texto.
 */
const ALLOWED_TAGS: Readonly<Record<string, string>> = {
  p: 'p',
  div: 'div',
  br: 'br',
  strong: 'strong',
  b: 'strong',
  em: 'em',
  i: 'em',
  u: 'u',
  ul: 'ul',
  ol: 'ol',
  li: 'li',
  span: 'span',
};
const VOID_TAGS = new Set(['br']);
// Elementos que se descartan con su contenido: nunca son texto de la descripción.
const UNSAFE_ELEMENTS =
  /<(script|style|head|title|iframe|object|embed|template|noscript|textarea|select|svg|math)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const TOKEN = /<!--[\s\S]*?-->|<(\/?)([a-z][a-z0-9]*)\b([^>]*)>/gi;
const STYLE_ATTRIBUTE = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
const FONT_SIZE = /(?:^|;)\s*font-size\s*:\s*(\d{1,2}(?:\.\d{1,3})?)(px|em|rem)\s*(?:;|$)/i;
const HAS_TAG = /<\/?[a-z][^>]*>/i;
const BARE_AMPERSAND = /&(?!(?:#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);)/gi;
const FONT_SIZE_RANGE: Readonly<Record<string, readonly [number, number]>> = {
  px: [8, 48],
  em: [0.5, 3],
  rem: [0.5, 3],
};

function escapeText(text: string): string {
  return text.replace(BARE_AMPERSAND, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** El único estilo que se conserva: el tamaño de letra, dentro de un rango razonable. */
function fontSizeOf(attributes: string): string | undefined {
  const style = STYLE_ATTRIBUTE.exec(attributes);
  const css = style?.[1] ?? style?.[2];
  if (css === undefined) return undefined;
  const match = FONT_SIZE.exec(css);
  const value = match?.[1];
  const unit = match?.[2]?.toLowerCase();
  if (value === undefined || unit === undefined) return undefined;
  const range = FONT_SIZE_RANGE[unit];
  const size = Number(value);
  if (range === undefined || size < range[0] || size > range[1]) return undefined;
  return `${value}${unit}`;
}

function plainTextToHtml(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== '')
    .map((paragraph) => `<p>${paragraph.split('\n').map(escapeText).join('<br>')}</p>`)
    .join('');
}

function sanitizeHtml(html: string): string {
  const out: string[] = [];
  const open: string[] = [];
  const safe = html.replace(UNSAFE_ELEMENTS, '');
  let last = 0;
  for (const match of safe.matchAll(TOKEN)) {
    out.push(escapeText(safe.slice(last, match.index)));
    last = match.index + match[0].length;
    const tag = ALLOWED_TAGS[match[2]?.toLowerCase() ?? ''];
    if (tag === undefined) continue;
    if (VOID_TAGS.has(tag)) {
      if (match[1] === '') out.push(`<${tag}>`);
    } else if (match[1] === '') {
      const size = tag === 'span' ? fontSizeOf(match[3] ?? '') : undefined;
      out.push(size === undefined ? `<${tag}>` : `<${tag} style="font-size: ${size}">`);
      open.push(tag);
    } else if (open.includes(tag)) {
      // Cierra también lo que quedó abierto adentro, para que el resultado sea HTML bien formado.
      for (let closing = open.pop(); closing !== undefined; closing = open.pop()) {
        out.push(`</${closing}>`);
        if (closing === tag) break;
      }
    }
  }
  out.push(escapeText(safe.slice(last)));
  for (let closing = open.pop(); closing !== undefined; closing = open.pop()) {
    out.push(`</${closing}>`);
  }
  return out.join('');
}

/**
 * HTML seguro para mostrar una descripción con formato: solo párrafos, saltos de línea, negrita,
 * cursiva, subrayado, listas y tamaño de letra; ningún otro atributo. El texto sin etiquetas (lo
 * que se cargaba antes del editor) pasa a párrafos. Sin texto visible, devuelve vacío.
 */
export function sanitizeRichText(input: string): string {
  const html = HAS_TAG.test(input) ? sanitizeHtml(input) : plainTextToHtml(input);
  return htmlToText(html) === '' ? '' : html;
}

/**
 * Cómo se guarda una descripción: con etiquetas, el HTML saneado; sin etiquetas, el texto tal cual
 * (sin espacios en los bordes), para no cambiar las descripciones en texto plano. Sin texto
 * visible, vacío.
 */
export function normalizeRichText(input: string): string {
  if (!HAS_TAG.test(input)) return input.trim();
  return sanitizeRichText(input);
}
