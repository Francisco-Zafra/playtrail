import type { CatalogGame, LibraryEntry, Preferences, Priority, Status } from './types';
import { STATUSES } from './types';

/** Minúsculas y sin diacríticos, para búsquedas tolerantes. */
export function norm(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

const ROMAN: Record<string, string> = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9' };

/**
 * Clave de título para comparar: sin mayúsculas, tildes ni signos, y con los numerales romanos
 * II–IX como cifras («Baldur's Gate III» = «Baldur’s Gate 3»). I y X se dejan, porque pueden ser palabras.
 */
export function titleKey(s: string): string {
  return norm(s)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .map((w) => ROMAN[w] ?? w)
    .join(' ');
}

export interface Filters {
  query: string;
  genre: string;
  priority: Priority | '';
  rating: Preferences['rating'];
}

export function matchesFilters(e: LibraryEntry, f: Filters): boolean {
  const q = norm(f.query.trim());
  if (q && !norm(e.game.title).includes(q)) return false;
  if (f.genre && !e.game.genres.includes(f.genre)) return false;
  if (f.priority && e.priority !== f.priority) return false;
  if (f.rating === 'none') {
    if (e.rating != null) return false;
  } else if (f.rating && !(e.rating != null && e.rating >= Number(f.rating))) return false;
  return true;
}

/** Duración a mostrar: la partida normal de IGDB si existe; si no, el playtime de RAWG. */
export function durationHours(g: CatalogGame): number | null {
  return g.timeToBeat?.normally ?? g.estimatedHours;
}

const desc = (a: number | null, b: number | null) => (b ?? -1) - (a ?? -1);
/**
 * Valoración para ordenar: la tuya; en el Backlog (aún sin jugar) la de IGDB, en la misma escala
 * de 0 a 5. Las secciones van por estado, así que no se comparan escalas distintas entre sí.
 */
export const ratingKey = (e: LibraryEntry): number | null =>
  e.status === 'backlog' ? (e.game.igdbRating != null ? e.game.igdbRating / 20 : null) : e.rating;
const PRIORITY_RANK: Record<Priority, number> = { high: 3, medium: 2, low: 1 };
/** Prioridad para ordenar: solo cuenta en el Backlog (en otro estado puede quedar una antigua). */
export const priorityKey = (e: LibraryEntry): number | null =>
  e.status === 'backlog' && e.priority ? PRIORITY_RANK[e.priority] : null;
/** De menor a mayor; los que no tienen dato, al final. */
const asc = (a: number | null, b: number | null) => (a ?? Infinity) - (b ?? Infinity) || 0;

export function sortEntries(list: LibraryEntry[], sort: Preferences['sort']): LibraryEntry[] {
  const out = list.slice();
  out.sort((a, b) => {
    switch (sort) {
      case 'title':
        return a.game.title.localeCompare(b.game.title, 'es');
      case 'rating':
        return desc(ratingKey(a), ratingKey(b)) || b.createdAt - a.createdAt;
      case 'hours':
        return desc(a.hoursPlayed, b.hoursPlayed) || b.createdAt - a.createdAt;
      case 'estimated':
        return desc(durationHours(a.game), durationHours(b.game)) || b.createdAt - a.createdAt;
      case 'shortest':
        return asc(durationHours(a.game), durationHours(b.game)) || b.createdAt - a.createdAt;
      case 'priority':
        return desc(priorityKey(a), priorityKey(b)) || b.createdAt - a.createdAt;
      default:
        return b.createdAt - a.createdAt;
    }
  });
  return out;
}

export function countByStatus(list: LibraryEntry[]): Record<Status | 'all', number> {
  const counts = { all: list.length } as Record<Status | 'all', number>;
  for (const s of STATUSES) counts[s] = 0;
  for (const e of list) counts[e.status]++;
  return counts;
}

export function genresOf(list: LibraryEntry[]): string[] {
  const set = new Set<string>();
  for (const e of list) for (const g of e.game.genres) set.add(g);
  return [...set].sort((a, b) => a.localeCompare(b, 'es'));
}

/**
 * Busca un registro existente que represente el mismo juego: mismo id interno, mismo
 * identificador externo (Steam, Wikidata, IGDB, RAWG id o slug) o, si alguno es manual, mismo título.
 * Las ediciones distintas en Wikidata son elementos distintos y no se consideran duplicadas.
 */
export function findDuplicate(entries: LibraryEntry[], game: CatalogGame): LibraryEntry | undefined {
  const ids = game.externalIds;
  const key = titleKey(game.title);
  return entries.find((e) => {
    if (e.gameId === game.id) return true;
    const x = e.game.externalIds;
    if (ids.wikidataId && x.wikidataId === ids.wikidataId) return true;
    if (ids.steamAppId && x.steamAppId === ids.steamAppId) return true;
    if (ids.igdbId && x.igdbId === ids.igdbId) return true;
    if (ids.igdbGameId && x.igdbGameId === ids.igdbGameId) return true;
    if (ids.rawgId && x.rawgId === ids.rawgId) return true;
    if (ids.rawgSlug && x.rawgSlug === ids.rawgSlug) return true;
    if ((game.source === 'manual' || e.game.source === 'manual') && titleKey(e.game.title) === key) return true;
    return false;
  });
}

export function releaseYear(g: CatalogGame): string | null {
  return g.releaseDate ? g.releaseDate.slice(0, 4) : null;
}

/** Normaliza horas introducidas por el usuario: vacío → null; negativo o no numérico → inválido. */
export function parseHours(raw: string): number | null | 'invalid' {
  const t = raw.trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0 || n > 100000) return 'invalid';
  return Math.round(n * 10) / 10;
}
