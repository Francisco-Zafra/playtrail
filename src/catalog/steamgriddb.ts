import { titleKey } from '../domain/library';
import type { CatalogGame } from '../domain/types';
import { httpFetch } from '../platform';

/**
 * SteamGridDB (API v2): carátulas (grids), logos, iconos y fondos hechos por la comunidad.
 * Autenticación con la clave personal de la cuenta: `Authorization: Bearer <clave>`.
 */
const API = 'https://www.steamgriddb.com/api/v2';

export type SgdbKind = 'grids' | 'logos' | 'icons' | 'heroes';

export interface SgdbGame {
  id: number;
  name: string;
  year: number | null;
  verified: boolean;
}

export interface SgdbImage {
  id: number;
  url: string;
  thumb: string;
  width: number;
  height: number;
  style: string;
  score: number;
}

export class SgdbError extends Error {
  constructor(
    readonly kind: 'key' | 'network' | 'http' | 'notfound',
    message: string,
  ) {
    super(message);
  }
}

const httpsOnly = (v: unknown): string | null => (typeof v === 'string' && /^https:\/\//.test(v) ? v : null);

export function parseImages(data: unknown): SgdbImage[] {
  if (!Array.isArray(data)) return [];
  const out: SgdbImage[] = [];
  for (const raw of data) {
    const d = raw as Record<string, unknown>;
    const url = httpsOnly(d?.url);
    if (!url || typeof d.id !== 'number') continue;
    out.push({
      id: d.id,
      url,
      thumb: httpsOnly(d.thumb) ?? url,
      width: typeof d.width === 'number' ? d.width : 0,
      height: typeof d.height === 'number' ? d.height : 0,
      style: Array.isArray(d.style) ? String(d.style[0] ?? '') : String(d.style ?? ''),
      score: typeof d.score === 'number' ? d.score : 0,
    });
  }
  return out;
}

export function parseGames(data: unknown): SgdbGame[] {
  if (!Array.isArray(data)) return [];
  return data
    .filter((d) => d && typeof d.id === 'number' && typeof d.name === 'string')
    .map((d) => ({
      id: d.id,
      name: d.name,
      year: typeof d.release_date === 'number' ? new Date(d.release_date * 1000).getUTCFullYear() : null,
      verified: d.verified === true,
    }));
}

/** Parámetros por tipo de imagen: solo estáticas, sin contenido adulto ni de broma. */
const FILTERS: Record<SgdbKind, Record<string, string>> = {
  grids: { dimensions: '600x900,342x482,660x930', types: 'static', nsfw: 'false', humor: 'false' },
  logos: { types: 'static', nsfw: 'false', humor: 'false' },
  icons: { types: 'static', nsfw: 'false', humor: 'false' },
  heroes: { types: 'static', nsfw: 'false', humor: 'false' },
};

export class SteamGridDb {
  private cache = new Map<string, unknown>();

  constructor(private readonly key: string) {}

  private async get(path: string, params: Record<string, string> = {}, signal?: AbortSignal): Promise<unknown> {
    const url = new URL(API + path);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const ck = url.toString();
    if (this.cache.has(ck)) return this.cache.get(ck);
    let res: Response;
    try {
      res = await httpFetch(url, { signal, headers: { Authorization: `Bearer ${this.key}` } });
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      throw new SgdbError('network', 'no se pudo contactar con SteamGridDB');
    }
    if (res.status === 401 || res.status === 403) throw new SgdbError('key', 'la clave de SteamGridDB no es válida');
    if (res.status === 404) throw new SgdbError('notfound', 'SteamGridDB no tiene este juego');
    if (!res.ok) throw new SgdbError('http', `SteamGridDB respondió ${res.status}`);
    const body = (await res.json()) as { success?: boolean; data?: unknown; errors?: string[] };
    if (body.success === false) throw new SgdbError('http', body.errors?.join(', ') || 'SteamGridDB devolvió un error');
    if (this.cache.size > 200) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(ck, body.data);
    return body.data;
  }

  /** Comprueba la clave con una búsqueda cualquiera. */
  async test() {
    await this.get('/search/autocomplete/' + encodeURIComponent('portal'));
  }

  async search(title: string, signal?: AbortSignal): Promise<SgdbGame[]> {
    return parseGames(await this.get('/search/autocomplete/' + encodeURIComponent(title), {}, signal));
  }

  /**
   * Juego de SteamGridDB que corresponde al de la biblioteca: por id ya conocido, por Steam AppID o
   * por título exacto. null si no hay una coincidencia segura (la interfaz ofrece elegir).
   */
  async match(g: CatalogGame, signal?: AbortSignal): Promise<SgdbGame | null> {
    if (g.externalIds.sgdbId) return { id: Number(g.externalIds.sgdbId), name: g.title, year: null, verified: true };
    if (g.externalIds.steamAppId) {
      try {
        const [hit] = parseGames([await this.get(`/games/steam/${encodeURIComponent(g.externalIds.steamAppId)}`, {}, signal)]);
        if (hit) return hit;
      } catch (e) {
        if (!(e instanceof SgdbError && e.kind === 'notfound')) throw e;
      }
    }
    const list = await this.search(g.title, signal);
    const key = titleKey(g.title);
    const exact = list.filter((x) => titleKey(x.name) === key);
    return exact.length === 1 ? exact[0] : null;
  }

  async images(kind: SgdbKind, gameId: number, signal?: AbortSignal): Promise<SgdbImage[]> {
    try {
      return parseImages(await this.get(`/${kind}/game/${gameId}`, FILTERS[kind], signal));
    } catch (e) {
      if (e instanceof SgdbError && e.kind === 'notfound') return [];
      throw e;
    }
  }
}
