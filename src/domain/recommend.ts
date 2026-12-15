import { durationHours, findDuplicate } from './library';
import { isUpcoming } from './releases';
import { positivePct, steamLabel, type SteamReviews } from './steam';
import type { CatalogGame, LibraryEntry, Priority } from './types';

/**
 * Recomendador propio (pestaña Descubrir). Todo se calcula en local a partir de la biblioteca:
 * - Cada juego de la biblioteca da una señal según su nota y su estado (ver entrySignal).
 * - El perfil de gustos suma esas señales por rasgo (géneros, etiquetas de IGDB y estudios).
 * - Un candidato puntúa por sus rasgos, por parecerse (según IGDB) a juegos que te gustaron y,
 *   un poco, por su nota en IGDB.
 * - La cola se ordena evitando que varios seguidos compartan género principal.
 * No se muestran porcentajes de afinidad: solo el motivo en palabras.
 */

/* ---------- Señales ---------- */

const RATING_SIGNAL = { 1: -2, 2: -1, 3: 0, 4: 1, 5: 2 } as const;

/**
 * Señal de un juego de la biblioteca, de -2 (no te gustó) a +2 (te encantó).
 * Manda la nota; sin nota, el estado da una señal débil. Abandonar no anula una buena nota:
 * solo resta algo si la nota es 3 o menos, o si no hay nota.
 */
export function entrySignal(e: Pick<LibraryEntry, 'rating' | 'status'>): number {
  if (e.rating != null) {
    const s = RATING_SIGNAL[e.rating];
    return e.status === 'abandoned' && e.rating <= 3 ? s - 0.25 : s;
  }
  switch (e.status) {
    case 'completed':
      return 0.6;
    case 'playing':
      return 0.4;
    case 'backlog':
      return 0.25;
    default:
      return -0.4;
  }
}

/** «No me interesa»: señal negativa débil (no significa que no te gustara). */
export const DISMISS_SIGNAL = -0.35;

/* ---------- Perfil ---------- */

export type FeatureKind = 'g' | 't' | 'd';
/** Peso de cada tipo de rasgo: el género pesa más que una etiqueta suelta. */
const KIND_WEIGHT: Record<FeatureKind, number> = { g: 1, t: 0.6, d: 0.8 };
/** Etiquetas de IGDB tan comunes que no dicen nada del gusto. */
const NOISE_TAGS = new Set(['Single player', 'Third person', 'First person', 'Action', 'Fantasy']);

export interface Feature {
  key: string;
  kind: FeatureKind;
  name: string;
}

export function featuresOf(g: Pick<CatalogGame, 'genres' | 'tags' | 'developers'>): Feature[] {
  const out: Feature[] = [];
  const seen = new Set<string>();
  const push = (kind: FeatureKind, name: string) => {
    const key = `${kind}:${name.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ key, kind, name });
  };
  for (const n of g.genres) push('g', n);
  for (const n of g.tags) if (!NOISE_TAGS.has(n)) push('t', n);
  for (const n of g.developers.slice(0, 3)) push('d', n);
  return out;
}

export interface Profile {
  /** Peso por rasgo: positivo = te gusta, negativo = no. */
  weights: Map<string, number>;
  names: Map<string, Feature>;
}

interface Signalled {
  game: Pick<CatalogGame, 'genres' | 'tags' | 'developers'>;
  signal: number;
}

/**
 * Perfil a partir de juegos con señal. Por rasgo: media de señales «encogida» hacia 0 (pocos
 * juegos no bastan para un peso alto) y multiplicada por un factor que crece despacio con el
 * número de juegos (un rasgo que se repite en lo que te gusta cuenta más).
 */
export function buildProfile(items: Signalled[]): Profile {
  const acc = new Map<string, { sum: number; n: number }>();
  const names = new Map<string, Feature>();
  for (const it of items) {
    for (const f of featuresOf(it.game)) {
      const a = acc.get(f.key) ?? { sum: 0, n: 0 };
      a.sum += it.signal;
      a.n += 1;
      acc.set(f.key, a);
      names.set(f.key, f);
    }
  }
  const weights = new Map<string, number>();
  for (const [k, { sum, n }] of acc) weights.set(k, (sum / (n + 2)) * Math.log2(2 + n));
  return { weights, names };
}

/** Perfil de la biblioteca (más los descartes como señal débil). */
export function libraryProfile(entries: LibraryEntry[], dismissed: Pick<CatalogGame, 'genres' | 'tags' | 'developers'>[] = []): Profile {
  return buildProfile([
    ...entries.map((e) => ({ game: e.game, signal: entrySignal(e) })),
    ...dismissed.map((game) => ({ game, signal: DISMISS_SIGNAL })),
  ]);
}

/** Afinidad por rasgos: suma ponderada, dividida por √n para no premiar fichas con muchos rasgos. */
export function contentScore(g: Pick<CatalogGame, 'genres' | 'tags' | 'developers'>, p: Profile): number {
  const fs = featuresOf(g);
  if (!fs.length) return 0;
  let s = 0;
  for (const f of fs) s += (p.weights.get(f.key) ?? 0) * KIND_WEIGHT[f.kind];
  return s / Math.sqrt(fs.length);
}

/** Rasgos del juego que más suman a tu favor, de mayor a menor. */
export function topFeatures(g: Pick<CatalogGame, 'genres' | 'tags' | 'developers'>, p: Profile, kinds: FeatureKind[] = ['g', 't']): Feature[] {
  return featuresOf(g)
    .filter((f) => kinds.includes(f.kind))
    .map((f) => ({ f, w: (p.weights.get(f.key) ?? 0) * KIND_WEIGHT[f.kind] }))
    .filter((x) => x.w > 0.15)
    .sort((a, b) => b.w - a.w)
    .map((x) => x.f);
}

/* ---------- Candidatos ---------- */

/** Juego que no está en la biblioteca, tal como llega de IGDB. */
export interface Candidate {
  game: CatalogGame;
  /** Nota de IGDB (0–100) y número de votos; null si no tiene. */
  igdbRating: number | null;
  ratingCount: number;
  /** gameId de los juegos de tu biblioteca de los que IGDB dice que es parecido. */
  similarTo: string[];
  /** En acceso anticipado según IGDB (Steam lo confirma o corrige al cargar la ficha). */
  earlyAccess?: boolean;
  /** Reseñas de Steam: undefined = sin consultar; null = no está en Steam o no hay datos. */
  steam?: SteamReviews | null;
}

export interface Filters {
  /** Año de lanzamiento mínimo y máximo (incluidos); null = sin límite. */
  yearFrom: number | null;
  yearTo: number | null;
  /** Géneros que no se quieren ver (por nombre). */
  excludedGenres: string[];
  /** Mínimo de reseñas en Steam (0 = sin mínimo), para no recibir juegos muy minoritarios. */
  minReviews: number;
}

export const NO_FILTERS: Filters = { yearFrom: null, yearTo: null, excludedGenres: [], minReviews: 0 };
/** Filtros iniciales: sin límite de años ni géneros, pero con un mínimo de popularidad. */
export const DEFAULT_FILTERS: Filters = { ...NO_FILTERS, minReviews: 500 };

export function passesFilters(g: CatalogGame, f: Filters): boolean {
  const y = g.releaseDate ? Number(g.releaseDate.slice(0, 4)) : null;
  if (f.yearFrom != null && (y == null || y < f.yearFrom)) return false;
  if (f.yearTo != null && (y == null || y > f.yearTo)) return false;
  if (f.excludedGenres.length && g.genres.some((x) => f.excludedGenres.includes(x))) return false;
  return true;
}

/** Hay que consultar Steam antes de poder decidir si se muestra. */
export const needsSteam = (c: Candidate) => c.steam === undefined && !!c.game.externalIds.steamAppId;

/**
 * Votos de IGDB equivalentes a un mínimo de reseñas de Steam, para juegos que no están en Steam
 * (en IGDB vota mucha menos gente: unas 50 veces menos).
 */
export const igdbMinFor = (minReviews: number) => (minReviews > 0 ? Math.max(5, Math.round(minReviews / 50)) : 0);

/**
 * Popularidad mínima: con reseñas de Steam, su número; sin ellas, los votos de IGDB. Si Steam aún
 * no se ha consultado, pasa de momento (se decide al llegar los datos).
 */
export function popularEnough(c: Candidate, minReviews: number): boolean {
  if (minReviews <= 0 || needsSteam(c)) return true;
  if (c.steam) return c.steam.total >= minReviews;
  return c.ratingCount >= igdbMinFor(minReviews);
}

const fmtInt = (n: number) => n.toLocaleString('es');

export interface Reason {
  /** Texto con partes resaltadas: las de índice impar van en negrita. */
  parts: string[];
}

export interface Recommendation {
  candidate: Candidate;
  score: number;
  reasons: Reason[];
}

const stars = (e: LibraryEntry) => (e.rating ? `${e.rating}★` : e.status === 'completed' ? 'completado' : e.status === 'playing' ? 'jugando' : '');

/** «A», «A y B», «A, B y C». */
export function joinEs(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;
}

/** Une textos resaltados en una sola frase: «Parecido a **A** (5★) y **B** (4★)». */
function listParts(lead: string, items: { name: string; note?: string }[]): Reason {
  const parts: string[] = [lead];
  items.forEach((it, i) => {
    parts.push(it.name);
    const sep = i === items.length - 1 ? '' : i === items.length - 2 ? ' y ' : ', ';
    parts.push((it.note ? ` (${it.note})` : '') + sep);
  });
  return { parts };
}

/**
 * Calidad según la gente: el porcentaje de reseñas positivas de Steam si hay suficientes; si no,
 * la nota de IGDB. Pesa menos que el gusto y cuenta más cuanto más gente opina.
 */
export function qualityScore(c: Candidate): number {
  if (c.steam && c.steam.total >= 10) {
    const conf = Math.min(1, Math.log10(c.steam.total) / 3.5);
    return ((positivePct(c.steam) - 78) / 10) * conf * 0.8;
  }
  if (c.igdbRating != null) return ((c.igdbRating - 72) / 14) * Math.min(1, c.ratingCount / 40) * 0.7;
  return -0.15;
}

/**
 * Puntúa un candidato y explica por qué. `byId` da los juegos de la biblioteca por gameId
 * (para las semillas de «parecido a»).
 */
export function scoreCandidate(c: Candidate, p: Profile, byId: Map<string, LibraryEntry>): Recommendation {
  const content = contentScore(c.game, p);

  const seeds = c.similarTo
    .map((id) => byId.get(id))
    .filter((e): e is LibraryEntry => !!e)
    .map((e) => ({ e, s: entrySignal(e) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s);
  // Rendimientos decrecientes: la segunda y siguientes semillas suman menos.
  const similar = seeds.reduce((sum, x, i) => sum + (x.s * 1.4) / (1 + i * 0.6), 0);

  const quality = qualityScore(c);

  const reasons: Reason[] = [];
  if (seeds.length) reasons.push(listParts('Parecido a ', seeds.slice(0, 2).map((x) => ({ name: x.e.game.title, note: stars(x.e) }))));

  const devs = c.game.developers.filter((d) => (p.weights.get(`d:${d.toLowerCase()}`) ?? 0) > 0.3);
  if (devs.length && reasons.length < 2) {
    const fav = [...byId.values()]
      .filter((e) => entrySignal(e) > 0.5 && e.game.developers.some((d) => devs.includes(d)))
      .sort((a, b) => entrySignal(b) - entrySignal(a))[0];
    reasons.push(fav ? { parts: ['Del estudio de ', fav.game.title, ` (${devs[0]})`] } : { parts: ['De ', devs[0], ', un estudio que te gusta'] });
  }

  const feats = topFeatures(c.game, p).slice(0, 3);
  if (feats.length && reasons.length < 2) reasons.push(listParts('Encaja con lo que te gusta: ', feats.map((f) => ({ name: f.name }))));

  if (reasons.length < 2) {
    const label = c.steam ? steamLabel(c.steam) : null;
    if (c.steam && label && c.steam.total >= 1000 && positivePct(c.steam) >= 90)
      reasons.push({ parts: ['Reseñas ', `«${label}»`, ` en Steam (${positivePct(c.steam)} % de ${fmtInt(c.steam.total)})`] });
    else if (!c.steam && c.igdbRating != null && c.igdbRating >= 85 && c.ratingCount >= 30)
      reasons.push({ parts: ['Muy bien valorado en IGDB: ', `${Math.round(c.igdbRating)}/100`] });
  }

  if (!reasons.length) reasons.push({ parts: ['Para salir un poco de lo habitual'] });

  return { candidate: c, score: content + similar + quality, reasons };
}

/**
 * Cola de recomendaciones: sin lo que ya tienes ni lo descartado, con los filtros aplicados,
 * ordenada por puntuación y diversificada: cada juego pierde puntos si su género principal ya ha
 * salido entre los últimos elegidos, y no van más de dos seguidos del mismo género principal
 * mientras quede otro que encaje (puntuación positiva).
 */
export function rankCandidates(
  pool: Candidate[],
  entries: LibraryEntry[],
  opts: { profile: Profile; filters: Filters; exclude: Set<string> },
): Recommendation[] {
  const byId = new Map(entries.map((e) => [e.gameId, e]));
  const scored = pool
    .filter((c) => !opts.exclude.has(c.game.id) && !findDuplicate(entries, c.game) && passesFilters(c.game, opts.filters) && popularEnough(c, opts.filters.minReviews))
    .map((c) => scoreCandidate(c, opts.profile, byId));

  const out: Recommendation[] = [];
  const recent: string[] = [];
  const left = scored.sort((a, b) => b.score - a.score);
  while (left.length) {
    let best = 0;
    let bestScore = -Infinity;
    const n = recent.length;
    const streak = n >= 2 && recent[n - 1] && recent[n - 1] === recent[n - 2] ? recent[n - 1] : null;
    const window = Math.min(left.length, 40);
    const canBreak = streak != null && left.slice(0, window).some((r) => r.score > 0 && r.candidate.game.genres[0] !== streak);
    for (let i = 0; i < window; i++) {
      const g = left[i].candidate.game.genres[0];
      if (canBreak && g === streak) continue;
      const repeats = g ? recent.filter((x) => x === g).length : 0;
      const s = left[i].score - repeats * 0.7;
      if (s > bestScore) {
        bestScore = s;
        best = i;
      }
    }
    const [pick] = left.splice(best, 1);
    out.push(pick);
    recent.push(pick.candidate.game.genres[0] ?? '');
    if (recent.length > 4) recent.shift();
  }
  return out;
}

/* ---------- Qué juego ahora (backlog) ---------- */

const PRIORITY_BONUS: Record<Priority, number> = { high: 1.6, medium: 0.8, low: 0 };
const PRIORITY_TEXT: Record<Priority, string> = { high: 'Prioridad alta', medium: 'Prioridad media', low: 'Prioridad baja' };

export interface BacklogPick {
  entry: LibraryEntry;
  score: number;
  reasons: Reason[];
}

/** Juego de la biblioteca con más rasgos en común con este, entre los que te gustaron. */
function closestLiked(g: CatalogGame, liked: LibraryEntry[]): LibraryEntry | null {
  const mine = new Set(featuresOf(g).filter((f) => f.kind !== 't').map((f) => f.key));
  const tags = new Set(featuresOf(g).filter((f) => f.kind === 't').map((f) => f.key));
  let best: LibraryEntry | null = null;
  let bestN = 1.9;
  for (const e of liked) {
    let n = 0;
    for (const f of featuresOf(e.game)) n += mine.has(f.key) ? 1 : tags.has(f.key) ? 0.5 : 0;
    n += entrySignal(e) * 0.2;
    if (n > bestN) {
      bestN = n;
      best = e;
    }
  }
  return best;
}

/**
 * Ordena el backlog para elegir el siguiente juego: gustos (perfil sin el propio backlog) más
 * la prioridad que le diste. Los que aún no han salido no cuentan. Los juegos cortos reciben un pequeño empujón.
 */
export function rankBacklog(entries: LibraryEntry[]): BacklogPick[] {
  const played = entries.filter((e) => e.status !== 'backlog');
  const p = buildProfile(played.map((e) => ({ game: e.game, signal: entrySignal(e) })));
  const liked = played.filter((e) => entrySignal(e) >= 1);
  return entries
    .filter((e) => e.status === 'backlog' && !isUpcoming(e))
    .map((entry) => {
      const h = durationHours(entry.game);
      const short = h != null && h <= 12;
      const score = contentScore(entry.game, p) + (entry.priority ? PRIORITY_BONUS[entry.priority] : 0.4) + (short ? 0.3 : 0);
      const reasons: Reason[] = [];
      if (entry.priority) reasons.push({ parts: [PRIORITY_TEXT[entry.priority]] });
      const near = closestLiked(entry.game, liked);
      if (near) reasons.push({ parts: ['Se parece a ', near.game.title, ` (${stars(near)})`] });
      else {
        const feats = topFeatures(entry.game, p).slice(0, 2);
        if (feats.length) reasons.push(listParts('Encaja con lo que te gusta: ', feats.map((f) => ({ name: f.name }))));
      }
      if (short) reasons.push({ parts: ['Corto: ', `≈ ${h!.toLocaleString('es', { maximumFractionDigits: 1 })} h`] });
      return { entry, score, reasons };
    })
    .sort((a, b) => b.score - a.score);
}

/* ---------- Semillas para buscar candidatos ---------- */

/** Juegos de la biblioteca que sirven de punto de partida (los que más te gustaron, con id de IGDB). */
export function seedEntries(entries: LibraryEntry[], max = 25): LibraryEntry[] {
  return entries
    .filter((e) => e.game.externalIds.igdbGameId && entrySignal(e) >= 0.6)
    .sort((a, b) => entrySignal(b) - entrySignal(a) || b.updatedAt - a.updatedAt)
    .slice(0, max);
}

/** Géneros y etiquetas del perfil con más peso, para buscar juegos fuera de los «parecidos». */
export function topProfileNames(p: Profile, kind: FeatureKind, n: number): string[] {
  return [...p.weights.entries()]
    .filter(([k, w]) => k.startsWith(kind + ':') && w > 0.3)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([k]) => p.names.get(k)!.name);
}
