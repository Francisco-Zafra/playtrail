import { libraryProfile, seedEntries, topProfileNames, type Candidate, type Filters } from '../domain/recommend';
import type { LibraryEntry } from '../domain/types';
import { GAME_FIELDS, igdbToGame, isPlayableType } from './igdb';

/** Lo único que se necesita del cliente de IGDB (permite simularlo en pruebas). */
export interface IgdbQuery {
  query(endpoint: string, body: string, signal?: AbortSignal): Promise<unknown>;
}

const FIELDS = `${GAME_FIELDS},game_status.status`;
/** Resultados por búsqueda de género o tema. */
const PAGE = 40;

type Named = { id?: unknown; name?: unknown };
interface SeedRow {
  id: number;
  similar_games?: unknown;
  genres?: Named[];
  themes?: Named[];
}

const ids = (list: Iterable<number>) => `(${[...list].map((n) => Math.trunc(n)).join(',')})`;

function nameIds(rows: SeedRow[], key: 'genres' | 'themes'): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows)
    for (const x of Array.isArray(r[key]) ? r[key]! : [])
      if (typeof x?.id === 'number' && typeof x?.name === 'string') m.set(x.name, x.id);
  return m;
}

function yearClause(f: Filters): string {
  let s = '';
  if (f.yearFrom != null) s += ` & first_release_date >= ${Date.UTC(f.yearFrom, 0, 1) / 1000}`;
  if (f.yearTo != null) s += ` & first_release_date < ${Date.UTC(f.yearTo + 1, 0, 1) / 1000}`;
  return s;
}

function toCandidate(raw: unknown, nowSec: number): Candidate | null {
  const r = raw as { total_rating?: unknown; total_rating_count?: unknown; first_release_date?: unknown; game_type?: { type?: unknown }; game_status?: { status?: unknown } };
  if (!r || !isPlayableType(r)) return null;
  // Solo juegos ya publicados.
  if (typeof r.first_release_date !== 'number' || r.first_release_date > nowSec) return null;
  const game = igdbToGame(raw);
  if (!game) return null;
  return {
    game,
    igdbRating: typeof r.total_rating === 'number' ? Math.round(r.total_rating * 10) / 10 : null,
    ratingCount: typeof r.total_rating_count === 'number' ? r.total_rating_count : 0,
    ...(typeof r.game_status?.status === 'string' && /early access/i.test(r.game_status.status) ? { earlyAccess: true } : {}),
    similarTo: [],
  };
}

export interface FetchOptions {
  filters: Filters;
  /** Ids de IGDB que no hace falta traer (biblioteca y descartes). */
  skipIgdbIds: Set<number>;
  /** Página de las búsquedas por género (0 = las mejor valoradas). */
  page?: number;
  signal?: AbortSignal;
  now?: Date;
}

/**
 * Candidatos de IGDB para la biblioteca:
 * 1. Los «similar_games» de los juegos que más te gustaron (se anota de cuál viene cada uno).
 * 2. Los mejor valorados de tus géneros principales y de la mezcla de género y tema favoritos,
 *    para no quedarse solo en el vecindario de lo conocido.
 * Unas 7 consultas (IGDB admite 4 por segundo; el cliente ya las espacia).
 */
export async function fetchCandidates(igdb: IgdbQuery, entries: LibraryEntry[], opts: FetchOptions): Promise<Candidate[]> {
  const nowSec = Math.floor((opts.now ?? new Date()).getTime() / 1000);
  const page = opts.page ?? 0;
  const out = new Map<string, Candidate>();
  const add = (raw: unknown, similarTo?: string[]) => {
    const c = toCandidate(raw, nowSec);
    if (!c || opts.skipIgdbIds.has(Number(c.game.externalIds.igdbGameId))) return;
    const prev = out.get(c.game.id);
    if (prev) prev.similarTo = [...new Set([...prev.similarTo, ...(similarTo ?? [])])];
    else out.set(c.game.id, { ...c, similarTo: similarTo ?? [] });
  };

  // 1. Semillas: sus juegos parecidos y los ids de sus géneros y temas.
  const seeds = seedEntries(entries);
  const seedByIgdb = new Map(seeds.map((e) => [Number(e.game.externalIds.igdbGameId), e.gameId]));
  let seedRows: SeedRow[] = [];
  if (seeds.length) {
    const rows = await igdb.query('games', `fields similar_games,genres.name,themes.name; where id = ${ids(seedByIgdb.keys())}; limit 50;`, opts.signal);
    seedRows = Array.isArray(rows) ? (rows as SeedRow[]).filter((r) => typeof r?.id === 'number') : [];
  }
  const similarOf = new Map<number, string[]>();
  for (const r of seedRows) {
    const from = seedByIgdb.get(r.id);
    if (!from || !Array.isArray(r.similar_games)) continue;
    for (const s of r.similar_games)
      if (typeof s === 'number' && !opts.skipIgdbIds.has(s) && !seedByIgdb.has(s)) similarOf.set(s, [...(similarOf.get(s) ?? []), from]);
  }
  if (similarOf.size) {
    const rows = await igdb.query('games', `fields ${FIELDS}; where id = ${ids(similarOf.keys())} & version_parent = null; limit 500;`, opts.signal);
    for (const r of Array.isArray(rows) ? rows : []) add(r, similarOf.get((r as { id: number }).id));
  }

  // 2. Búsquedas por gustos (los nombres del perfil se traducen a ids con las filas de las semillas).
  const profile = libraryProfile(entries);
  const genreIds = nameIds(seedRows, 'genres');
  const themeIds = nameIds(seedRows, 'themes');
  const genres = topProfileNames(profile, 'g', 6).filter((n) => genreIds.has(n)).slice(0, 3).map((n) => genreIds.get(n)!);
  const themes = topProfileNames(profile, 't', 10).filter((n) => themeIds.has(n)).slice(0, 2).map((n) => themeIds.get(n)!);
  const conds = [
    ...genres.map((g) => `genres = (${g})`),
    ...themes.map((t, i) => (genres[i] != null ? `genres = (${genres[i]}) & themes = (${t})` : `themes = (${t})`)),
  ];
  const skip = opts.skipIgdbIds.size ? ` & id != ${ids(opts.skipIgdbIds)}` : '';
  for (const cond of conds) {
    const body =
      `fields ${FIELDS}; where ${cond} & total_rating_count >= 15 & version_parent = null & first_release_date < ${nowSec}` +
      `${yearClause(opts.filters)}${skip}; sort total_rating desc; limit ${PAGE}; offset ${page * PAGE};`;
    const rows = await igdb.query('games', body, opts.signal);
    for (const r of Array.isArray(rows) ? rows : []) add(r);
  }

  return [...out.values()];
}
