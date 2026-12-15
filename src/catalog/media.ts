import type { CatalogGame } from '../domain/types';
import { httpFetch } from '../platform';
import type { IgdbQuery } from './discovery';
import { igdbImage } from './igdb';

/**
 * Tráileres y capturas de un juego para verlos sin ir a la tienda:
 * - Steam (appdetails, sin clave): tráileres en HLS y capturas a 1080p.
 * - IGDB, si el juego no está en Steam o Steam no da nada: capturas e ilustraciones, y los
 *   tráileres de YouTube como enlace (no se incrustan).
 */
export type MediaItem =
  | { kind: 'video'; id: string; name: string; thumb: string; hls?: string; mp4?: string }
  | { kind: 'image'; id: string; thumb: string; full: string }
  | { kind: 'youtube'; id: string; name: string; thumb: string; url: string };

export interface GameMedia {
  items: MediaItem[];
  source: 'steam' | 'igdb' | null;
  /** Datos de la ficha de Steam (en español si el juego los tiene traducidos). */
  steam?: SteamInfo;
}

export interface SteamInfo {
  /** Steam lo marca con el género 70, «Acceso anticipado». */
  earlyAccess: boolean;
  /** Resumen corto de la tienda. */
  lead: string | null;
  /** «Acerca de este juego», en texto plano. */
  about: string | null;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', iexcl: '¡', iquest: '¿' };

/** HTML de la tienda a texto plano: párrafos, títulos y listas como saltos de línea; sin imágenes. */
export function steamHtmlToText(html: unknown, max = 4000): string | null {
  if (typeof html !== 'string' || !html.trim()) return null;
  let t = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<\/(p|div|h[1-6]|ul|ol)>/gi, '\n')
    .replace(/<(h[1-6])[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!t) return null;
  if (t.length > max) t = t.slice(0, max - 1).trimEnd() + '…';
  return t;
}

export function parseSteamInfo(body: unknown, appId: string): SteamInfo | null {
  const d = (body as Record<string, { success?: unknown; data?: Record<string, unknown> }> | null)?.[appId];
  if (!d || d.success !== true || !d.data) return null;
  const genres = Array.isArray(d.data.genres) ? (d.data.genres as { id?: unknown }[]) : [];
  return {
    earlyAccess: genres.some((g) => String(g?.id) === '70'),
    lead: steamHtmlToText(d.data.short_description, 600),
    about: steamHtmlToText(d.data.about_the_game),
  };
}

const https = (v: unknown) => (typeof v === 'string' && /^https:\/\//.test(v) ? v : null);

export function parseSteamMedia(body: unknown, appId: string): MediaItem[] {
  const d = (body as Record<string, { success?: unknown; data?: { movies?: unknown; screenshots?: unknown } }> | null)?.[appId];
  if (!d || d.success !== true || !d.data) return [];
  const out: MediaItem[] = [];
  const movies = Array.isArray(d.data.movies) ? (d.data.movies as Record<string, unknown>[]) : [];
  // Los destacados primero, como en la tienda.
  movies.sort((a, b) => Number(b.highlight === true) - Number(a.highlight === true));
  for (const m of movies) {
    const hls = https(m.hls_h264);
    const mp4 = https((m.mp4 as { max?: unknown } | undefined)?.max) ?? https((m.mp4 as { 480?: unknown } | undefined)?.[480]);
    const thumb = https(m.thumbnail);
    if ((!hls && !mp4) || !thumb) continue;
    out.push({ kind: 'video', id: `sv-${String(m.id)}`, name: typeof m.name === 'string' ? m.name : 'Tráiler', thumb, ...(hls ? { hls } : {}), ...(mp4 ? { mp4 } : {}) });
  }
  const shots = Array.isArray(d.data.screenshots) ? (d.data.screenshots as Record<string, unknown>[]) : [];
  for (const s of shots) {
    const thumb = https(s.path_thumbnail);
    const full = https(s.path_full);
    if (thumb && full) out.push({ kind: 'image', id: `ss-${String(s.id)}`, thumb, full });
  }
  return out;
}

export function parseIgdbMedia(rows: unknown): MediaItem[] {
  const r = (Array.isArray(rows) ? rows[0] : null) as {
    screenshots?: { image_id?: unknown }[];
    artworks?: { image_id?: unknown }[];
    videos?: { video_id?: unknown; name?: unknown }[];
  } | null;
  if (!r) return [];
  const out: MediaItem[] = [];
  for (const v of r.videos ?? [])
    if (typeof v?.video_id === 'string' && /^[\w-]{6,20}$/.test(v.video_id))
      out.push({
        kind: 'youtube',
        id: `yt-${v.video_id}`,
        name: typeof v.name === 'string' ? v.name : 'Tráiler',
        thumb: `https://i.ytimg.com/vi/${v.video_id}/hqdefault.jpg`,
        url: `https://www.youtube.com/watch?v=${v.video_id}`,
      });
  for (const s of [...(r.screenshots ?? []), ...(r.artworks ?? [])])
    if (typeof s?.image_id === 'string' && /^[\w-]+$/.test(s.image_id))
      out.push({ kind: 'image', id: `ig-${s.image_id}`, thumb: igdbImage(s.image_id, 'screenshot_med'), full: igdbImage(s.image_id, '1080p') });
  return out;
}

/** Ficha completa de Steam en español: tráileres, capturas, géneros y textos en una sola petición. */
async function steamDetails(appId: string, signal?: AbortSignal): Promise<{ items: MediaItem[]; info: SteamInfo | null }> {
  const res = await httpFetch(`https://store.steampowered.com/api/appdetails?appids=${appId}&l=spanish`, { signal });
  if (!res.ok) throw new Error(`Steam respondió ${res.status}`);
  const body = await res.json();
  return { items: parseSteamMedia(body, appId), info: parseSteamInfo(body, appId) };
}

async function igdbMedia(igdb: IgdbQuery, id: string, signal?: AbortSignal): Promise<MediaItem[]> {
  return parseIgdbMedia(await igdb.query('games', `fields screenshots.image_id,artworks.image_id,videos.video_id,videos.name; where id = ${Math.trunc(Number(id))};`, signal));
}

/** Caché en memoria por juego (las URL de Steam llevan marcas que cambian; no se guardan en disco). */
const cache = new Map<string, Promise<GameMedia>>();

/** Tráileres y capturas de un juego de la tienda de Steam que aún no está en la biblioteca. */
export function loadSteamMedia(appId: string): Promise<GameMedia> {
  const key = `steam-${appId}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const p = steamDetails(appId).then(
    (r): GameMedia => ({ items: r.items, source: r.items.length ? 'steam' : null, ...(r.info ? { steam: r.info } : {}) }),
    (): GameMedia => ({ items: [], source: null }),
  );
  cache.set(key, p);
  p.then((m) => !m.items.length && cache.delete(key));
  if (cache.size > 60) cache.delete(cache.keys().next().value!);
  return p;
}

export function loadGameMedia(game: CatalogGame, igdb: IgdbQuery | null): Promise<GameMedia> {
  const hit = cache.get(game.id);
  if (hit) return hit;
  const run = async (): Promise<GameMedia> => {
    const appId = game.externalIds.steamAppId;
    let steam: SteamInfo | undefined;
    if (appId && /^\d+$/.test(appId)) {
      const r = await steamDetails(appId).catch(() => null);
      if (r?.info) steam = r.info;
      if (r?.items.length) return { items: r.items, source: 'steam', ...(steam ? { steam } : {}) };
    }
    const igdbId = game.externalIds.igdbGameId;
    if (igdb && igdbId) {
      const items = await igdbMedia(igdb, igdbId).catch(() => []);
      if (items.length) return { items, source: 'igdb', ...(steam ? { steam } : {}) };
    }
    return { items: [], source: null, ...(steam ? { steam } : {}) };
  };
  const p = run();
  cache.set(game.id, p);
  // Si falló todo (p. ej. sin red), se podrá reintentar más tarde.
  p.then((m) => !m.items.length && !m.steam && cache.delete(game.id));
  if (cache.size > 60) cache.delete(cache.keys().next().value!);
  return p;
}
