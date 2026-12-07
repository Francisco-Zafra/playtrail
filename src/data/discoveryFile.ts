import { normalizeGame } from '../domain/catalogGame';
import { DEFAULT_FILTERS, type Candidate, type Filters } from '../domain/recommend';
import type { SteamReviews } from '../domain/steam';
import type { CatalogGame } from '../domain/types';

/**
 * Archivo discovery.json: historial de Descubrir, filtros y la última tanda de candidatos de IGDB.
 * Va aparte de la biblioteca: lo saltado o descartado no forma parte de ella.
 */
export const DISCOVERY_VERSION = 1;

/**
 * saved = Guardar (al backlog); dismissed = No me interesa; skipped = Saltar (vuelve a salir
 * pasados unos días); played = Ya lo he jugado (entra en la biblioteca con su estado).
 */
export type DiscoveryAction = 'saved' | 'dismissed' | 'skipped' | 'played';

export interface HistoryItem {
  action: DiscoveryAction;
  /** Milisegundos epoch. */
  at: number;
  title: string;
  /** Ficha del juego: solo se guarda en los descartes (para listarlos y como señal débil). */
  game?: CatalogGame;
}

export interface Pool {
  fetchedAt: number;
  /** Página de las búsquedas por género ya traída. */
  page: number;
  /** Filtros de año con los que se buscó (si cambian, se vuelve a buscar). */
  yearKey: string;
  candidates: Candidate[];
}

export interface DiscoveryData {
  history: Record<string, HistoryItem>;
  filters: Filters;
  pool: Pool | null;
}

export const EMPTY_DISCOVERY: DiscoveryData = { history: {}, filters: DEFAULT_FILTERS, pool: null };

/** Días que tarda en volver a salir un juego saltado. */
export const SKIP_DAYS = 3;

export const yearKey = (f: Filters) => `${f.yearFrom ?? ''}-${f.yearTo ?? ''}`;

const ACTIONS: DiscoveryAction[] = ['saved', 'dismissed', 'skipped', 'played'];
const year = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 1950 && v <= 2100 ? v : null);
const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : null);

export function parseFilters(raw: unknown): Filters {
  const f = obj(raw);
  if (!f) return DEFAULT_FILTERS;
  return {
    minReviews: typeof f.minReviews === 'number' && Number.isInteger(f.minReviews) && f.minReviews >= 0 ? Math.min(f.minReviews, 1_000_000) : DEFAULT_FILTERS.minReviews,
    yearFrom: year(f.yearFrom),
    yearTo: year(f.yearTo),
    excludedGenres: Array.isArray(f.excludedGenres) ? f.excludedGenres.filter((x): x is string => typeof x === 'string').slice(0, 50) : [],
  };
}

function parseSteam(raw: unknown): SteamReviews | null {
  const r = obj(raw);
  if (!r || typeof r.total !== 'number' || typeof r.positive !== 'number' || r.total < 0) return null;
  return { total: r.total, positive: Math.min(r.positive, r.total), fetchedAt: typeof r.fetchedAt === 'string' ? r.fetchedAt.slice(0, 40) : '' };
}

function parseCandidate(raw: unknown): Candidate | null {
  const c = obj(raw);
  const g = obj(c?.game);
  if (!c || !g || typeof g.id !== 'string' || typeof g.title !== 'string') return null;
  return {
    game: normalizeGame(g, g.id),
    igdbRating: typeof c.igdbRating === 'number' ? c.igdbRating : null,
    ratingCount: typeof c.ratingCount === 'number' ? c.ratingCount : 0,
    similarTo: Array.isArray(c.similarTo) ? c.similarTo.filter((x): x is string => typeof x === 'string') : [],
    ...(c.steam !== undefined ? { steam: parseSteam(c.steam) } : {}),
    ...(c.earlyAccess === true ? { earlyAccess: true } : {}),
  };
}

/** Lee el archivo con tolerancia: lo que no se entienda se descarta. */
export function parseDiscovery(text: string | null): DiscoveryData {
  if (!text) return EMPTY_DISCOVERY;
  const d = obj(JSON.parse(text));
  if (!d) return EMPTY_DISCOVERY;
  const history: Record<string, HistoryItem> = {};
  for (const [id, raw] of Object.entries(obj(d.history) ?? {})) {
    const h = obj(raw);
    if (!h || !ACTIONS.includes(h.action as DiscoveryAction) || typeof h.at !== 'number') continue;
    const g = obj(h.game);
    history[id] = {
      action: h.action as DiscoveryAction,
      at: h.at,
      title: typeof h.title === 'string' ? h.title.slice(0, 300) : id,
      ...(g ? { game: normalizeGame(g, id) } : {}),
    };
  }
  const p = obj(d.pool);
  const pool: Pool | null =
    p && typeof p.fetchedAt === 'number' && Array.isArray(p.candidates)
      ? {
          fetchedAt: p.fetchedAt,
          page: typeof p.page === 'number' ? p.page : 0,
          yearKey: typeof p.yearKey === 'string' ? p.yearKey : '-',
          candidates: p.candidates.map(parseCandidate).filter((c): c is Candidate => !!c),
        }
      : null;
  return { history, filters: parseFilters(d.filters), pool };
}

export function serializeDiscovery(d: DiscoveryData): string {
  return JSON.stringify({ version: DISCOVERY_VERSION, ...d });
}

/** Juegos que no deben salir en la cola: descartados y saltados hace poco. */
export function excludedIds(history: Record<string, HistoryItem>, now = Date.now()): Set<string> {
  const out = new Set<string>();
  for (const [id, h] of Object.entries(history)) {
    if (h.action === 'dismissed') out.add(id);
    else if (h.action === 'skipped' && now - h.at < SKIP_DAYS * 86_400_000) out.add(id);
  }
  return out;
}
