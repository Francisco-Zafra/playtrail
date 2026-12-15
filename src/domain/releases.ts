import type { CatalogGame, LibraryEntry, Status } from './types';
import { STATUS_META } from './types';

/**
 * Lanzamientos: juegos del Backlog que aún no han salido. Siguen teniendo el estado Backlog, pero se
 * muestran en su propia vista. No se guarda nada: se deduce de la fecha, así que el día que salen
 * pasan solos al Backlog.
 */

const pad = (n: number) => String(n).padStart(2, '0');

/** Fecha local de hoy (YYYY-MM-DD). */
export const todayIso = (now = new Date()) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

const fromSteam = (g: CatalogGame) => g.id.startsWith('m-steam');

/** Si el juego aún no ha salido, según su fecha y lo que significa no tenerla en cada fuente. */
export function isUnreleased(g: CatalogGame, today = todayIso()): boolean {
  const d = g.releaseDate;
  // IGDB, RAWG y Steam dejan sin fecha los juegos por anunciar; en Wikidata o a mano solo es un dato que falta.
  if (!d) return g.source === 'igdb' || g.source === 'rawg' || fromSteam(g);
  // Las fichas de Steam solo llevan el año suelto si el juego no había salido al guardarlo (steamManualGame).
  if (d.length === 4 && fromSteam(g)) return d >= today.slice(0, 4);
  return d > today.slice(0, d.length);
}

export const isUpcoming = (e: Pick<LibraryEntry, 'status' | 'game'>, today = todayIso()) => e.status === 'backlog' && isUnreleased(e.game, today);

/** Dónde se verá un juego con ese estado, para los avisos («añadido a Lanzamientos»). */
export const placeName = (status: Status, game: CatalogGame) => (isUpcoming({ status, game }) ? 'Lanzamientos' : STATUS_META[status].many);

/**
 * Juegos cuya fecha conviene volver a consultar: los que no han salido y los que, la última vez que
 * se obtuvo su ficha, no habían salido (pueden haberse retrasado sin que la fecha guardada lo sepa).
 */
export const needsDateCheck = (e: LibraryEntry, today = todayIso()) =>
  e.status === 'backlog' && (isUnreleased(e.game, today) || (e.game.releaseDate ?? '') >= e.game.fetchedAt.slice(0, 10));

/** IGDB guarda «en algún momento de 2027» como 2027-12-31: ahí solo se sabe el año. */
const yearOnly = (d: string) => d.length === 4 || d.endsWith('-12-31');

const utc = (d: string) => Date.parse(`${d}T00:00:00Z`);
const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es', { ...o, timeZone: 'UTC' }).format(utc(d));

/** Fecha completa con la precisión que se conoce: «4 de febrero de 2027», «febrero de 2027» o «2027». */
export function releaseLabel(d: string | null): string {
  if (!d) return 'Sin fecha anunciada';
  if (yearOnly(d)) return d.slice(0, 4);
  return d.length === 7 ? fmt(`${d}-01`, { month: 'long', year: 'numeric' }) : fmt(d, { day: 'numeric', month: 'long', year: 'numeric' });
}

/** Texto corto de la tarjeta; el mes y el año ya están en el título del grupo. */
export function countdownLabel(d: string | null, today = todayIso()): string {
  if (!d) return 'Sin fecha';
  if (yearOnly(d)) return `En ${d.slice(0, 4)}`;
  if (d.length === 7) return 'Día por anunciar';
  const days = Math.round((utc(d) - utc(today)) / 86_400_000);
  return `${fmt(d, { day: 'numeric', month: 'short' })} · ${days === 1 ? 'mañana' : `en ${days} días`}`;
}

export interface ReleaseGroup {
  key: string;
  label: string;
  entries: LibraryEntry[];
}

/** Por mes, de más cercano a más lejano; tras los meses de cada año, los que solo tienen año; al final, sin fecha. */
export function groupReleases(entries: LibraryEntry[]): ReleaseGroup[] {
  const groups = new Map<string, ReleaseGroup>();
  for (const e of entries) {
    const d = e.game.releaseDate;
    const key = !d ? '9999' : yearOnly(d) ? `${d.slice(0, 4)}-99` : d.slice(0, 7);
    let g = groups.get(key);
    if (!g) {
      const text = !d ? 'Sin fecha anunciada' : yearOnly(d) ? `${d.slice(0, 4)}, sin fecha concreta` : releaseLabel(d.slice(0, 7));
      groups.set(key, (g = { key, label: text[0].toUpperCase() + text.slice(1), entries: [] }));
    }
    g.entries.push(e);
  }
  const out = [...groups.values()].sort((a, b) => a.key.localeCompare(b.key));
  for (const g of out) {
    g.entries.sort((a, b) => (a.game.releaseDate ?? '').localeCompare(b.game.releaseDate ?? '') || a.game.title.localeCompare(b.game.title, 'es'));
  }
  return out;
}
