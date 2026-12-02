// Formatos de archivos y textos largos para mostrar (historial, listados de archivos).

/** "820 B", "35 KB", "2,4 MB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024)
    return `${(bytes / 1024).toLocaleString('es-AR', { maximumFractionDigits: 0 })} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString('es-AR', { maximumFractionDigits: 1 })} MB`;
}

const WORD_TYPES = new Set([
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.oasis.opendocument.text',
]);

const EXCEL_TYPES = new Set([
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.oasis.opendocument.spreadsheet',
  'text/csv',
]);

/** El tipo de un archivo en palabras, por su MIME: PDF, Imagen, Word, Excel, Video o Archivo. */
export function fileKindLabel(mimeType: string): string {
  const type = mimeType.toLowerCase().split(';')[0]?.trim() ?? '';
  if (type === 'application/pdf') return 'PDF';
  if (type.startsWith('image/')) return 'Imagen';
  if (type.startsWith('video/')) return 'Video';
  if (WORD_TYPES.has(type)) return 'Word';
  if (EXCEL_TYPES.has(type)) return 'Excel';
  return 'Archivo';
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/** Un código numérico válido (`&#233;`, `&#xE9;`) o, si no lo es, la entidad tal cual. */
function fromCode(entity: string, code: number): string {
  return Number.isInteger(code) && code > 0 && code <= 0x10ffff
    ? String.fromCodePoint(code)
    : entity;
}

function decodeEntity(entity: string, name: string): string {
  if (/^#x/i.test(name)) return fromCode(entity, Number.parseInt(name.slice(2), 16));
  if (name.startsWith('#')) return fromCode(entity, Number.parseInt(name.slice(1), 10));
  return ENTITIES[name.toLowerCase()] ?? entity;
}

/**
 * Un texto enriquecido (HTML ya saneado por el core) como texto plano de una línea, cortado en
 * `max` caracteres con "…". Es solo para mostrar: los bloques se separan con un espacio, se sacan
 * las etiquetas y se decodifican las entidades comunes. Un texto plano queda igual (salvo el corte).
 */
export function richTextExcerpt(value: string, max = 120): string {
  const text = value
    .replace(/<(br|\/p|\/li|\/h[1-6]|\/div)\b[^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, decodeEntity)
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max).trimEnd()}…`;
}
