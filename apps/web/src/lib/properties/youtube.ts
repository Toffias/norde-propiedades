/** Un ID de video de YouTube: 11 caracteres de base64 para URLs. */
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com']);
/** Rutas de youtube.com que llevan el ID como segundo segmento (`/shorts/<id>`). */
const PATH_PREFIXES = new Set(['shorts', 'embed', 'live', 'v']);

/**
 * El ID del video de un link de YouTube (`youtu.be/<id>`, `watch?v=<id>`, `/shorts/<id>`,
 * `/embed/<id>`, `/live/<id>`), o `undefined` si el link no es de un video de YouTube.
 */
export function youtubeVideoId(url: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    // Un link que no es URL se muestra como botón, no como reproductor.
    return undefined;
  }
  if (parsed.protocol !== 'https:') return undefined;
  const host = parsed.hostname.toLowerCase();
  const segments = parsed.pathname.split('/').filter(Boolean);
  let id: string | undefined;
  if (host === 'youtu.be') {
    id = segments[0];
  } else if (HOSTS.has(host)) {
    const [first, second] = segments;
    if (first === 'watch') id = parsed.searchParams.get('v') ?? undefined;
    else if (first !== undefined && PATH_PREFIXES.has(first)) id = second;
  }
  return id !== undefined && VIDEO_ID.test(id) ? id : undefined;
}

/** El reproductor embebido, sin cookies de YouTube hasta que se toca play. */
export function youtubeEmbedUrl(id: string): string {
  return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
}

/** La miniatura del video (480x360), que YouTube sirve para todo video público. */
export function youtubeThumbnailUrl(id: string): string {
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
}
