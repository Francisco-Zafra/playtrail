import { cleanDescription, LIMITS } from '../domain/catalogGame';
import type { CatalogGame } from '../domain/types';
import { CatalogUnavailableError, type CatalogProvider } from './provider';
import { steamCoverUrl } from './wikidata';
import { httpFetch } from '../platform';

/**
 * Catálogo RAWG (https://rawg.io/apidocs), consultado directamente desde el navegador.
 * La clave la introduce cada persona en Ajustes y solo vive en el almacenamiento local del
 * navegador; nunca se incluye en el repositorio ni en el código compilado.
 *
 * Condiciones de RAWG: uso gratuito con atribución (enlace a RAWG donde se muestren sus datos).
 */
const API = 'https://api.rawg.io/api';
const STEAM_STORE_ID = 1;

export type RawgErrorKind = 'key' | 'rate' | 'network' | 'http';

export class RawgError extends CatalogUnavailableError {
  constructor(
    readonly kind: RawgErrorKind,
    message: string,
  ) {
    super(message);
  }
}

type Named = { name?: unknown; language?: unknown };
interface RawgGame {
  id: number;
  slug?: string;
  name?: string;
  released?: string | null;
  tba?: boolean;
  background_image?: string | null;
  playtime?: number;
  genres?: Named[];
  tags?: Named[];
  developers?: Named[];
  platforms?: { platform?: Named }[] | null;
  description_raw?: string;
}

const names = (list: Named[] | undefined | null, max: number) =>
  (list ?? [])
    .map((x) => x?.name)
    .filter((n): n is string => typeof n === 'string' && !!n.trim())
    .map((n) => n.trim().slice(0, 100))
    .slice(0, max);

const https = (u: unknown) => (typeof u === 'string' && /^https:\/\//.test(u) && u.length <= LIMITS.url ? u : null);

/** Miniatura redimensionada por el CDN de RAWG (más ligera que el original). */
export function rawgResized(url: string | null, width = 640): string | null {
  if (!url) return null;
  const m = url.match(/^(https:\/\/media\.rawg\.io\/media\/)(games|screenshots)\/(.+)$/);
  return m ? `${m[1]}resize/${width}/-/${m[2]}/${m[3]}` : null;
}

/** Extrae el AppID de una URL de la tienda de Steam. */
export function steamAppIdFromUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const m = url.match(/^https?:\/\/store\.steampowered\.com\/app\/(\d+)/);
  return m ? m[1] : null;
}

export function rawgToGame(r: RawgGame, fetchedAt = new Date().toISOString()): CatalogGame {
  const released = !r.tba && typeof r.released === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.released) ? r.released : null;
  return {
    id: `rawg-${r.id}`,
    title: (typeof r.name === 'string' && r.name.trim() ? r.name.trim() : `RAWG ${r.id}`).slice(0, LIMITS.title),
    coverUrl: null,
    backdropUrl: https(r.background_image),
    genres: names(r.genres, LIMITS.list),
    // RAWG mezcla etiquetas en inglés y ruso; se conservan las inglesas.
    tags: names((r.tags ?? []).filter((t) => t?.language !== 'rus'), LIMITS.tags),
    developers: names(r.developers, LIMITS.list),
    description: cleanDescription(r.description_raw),
    releaseDate: released,
    // `playtime` es la media de horas de los usuarios de RAWG: duración estimada, nunca horas jugadas.
    estimatedHours: typeof r.playtime === 'number' && r.playtime > 0 ? r.playtime : null,
    platforms: names((r.platforms ?? []).map((p) => p?.platform ?? {}), LIMITS.list),
    externalIds: { rawgId: String(r.id), ...(typeof r.slug === 'string' && r.slug ? { rawgSlug: r.slug.slice(0, LIMITS.id) } : {}) },
    source: 'rawg',
    fetchedAt,
  };
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new DOMException('Aborted', 'AbortError'));
    });
  });

export class RawgCatalog implements CatalogProvider {
  readonly id = 'rawg';
  readonly attribution = { label: 'RAWG', url: 'https://rawg.io/' };
  private cache = new Map<string, unknown>();

  constructor(private readonly key: string) {}

  private async get<T>(path: string, params: Record<string, string>, signal?: AbortSignal): Promise<T> {
    const url = new URL(API + path);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const cacheKey = url.toString();
    if (this.cache.has(cacheKey)) return this.cache.get(cacheKey) as T;
    url.searchParams.set('key', this.key);

    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await httpFetch(url, { signal });
      } catch (e) {
        if ((e as Error).name === 'AbortError') throw e;
        // RAWG no envía cabeceras CORS en algunas respuestas de error (p. ej. clave rechazada), así
        // que el navegador las ve como fallo de red: puede ser la clave o la conexión.
        throw new RawgError('network', 'no se pudo contactar con RAWG (revisa la clave o la conexión)');
      }
      if (res.ok) {
        const data = (await res.json()) as T;
        if (this.cache.size > 300) this.cache.delete(this.cache.keys().next().value!);
        this.cache.set(cacheKey, data);
        return data;
      }
      if (res.status === 401 || res.status === 403) throw new RawgError('key', 'la clave de RAWG no es válida');
      if ((res.status === 429 || res.status >= 500) && attempt < 2) {
        const ra = Number(res.headers.get('retry-after'));
        await wait(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 5) * 1000 : 1000 * 2 ** attempt, signal);
        continue;
      }
      if (res.status === 429) throw new RawgError('rate', 'RAWG ha alcanzado el límite de consultas; inténtalo más tarde');
      throw new RawgError('http', `RAWG respondió ${res.status}`);
    }
  }

  async search(query: string, signal?: AbortSignal): Promise<CatalogGame[]> {
    const q = query.trim();
    if (!q) return [];
    const data = await this.get<{ results?: RawgGame[] }>(
      '/games',
      { search: q, search_precise: 'true', exclude_additions: 'true', page_size: '12' },
      signal,
    );
    const now = new Date().toISOString();
    return (data.results ?? []).filter((r) => typeof r?.id === 'number').map((r) => rawgToGame(r, now));
  }

  /**
   * Ficha completa (descripción, desarrolladores…) y tiendas, para obtener el AppID de Steam y su
   * carátula vertical. Se pide solo al elegir un juego, no en cada búsqueda.
   */
  async details(game: CatalogGame, signal?: AbortSignal): Promise<CatalogGame> {
    const id = game.externalIds.rawgId;
    if (!id) return game;
    const [full, stores] = await Promise.all([
      this.get<RawgGame>(`/games/${encodeURIComponent(id)}`, {}, signal),
      this.get<{ results?: { store_id?: number; url?: string }[] }>(`/games/${encodeURIComponent(id)}/stores`, {}, signal).catch((e) => {
        if ((e as Error).name === 'AbortError') throw e;
        return { results: [] };
      }),
    ]);
    const g = rawgToGame({ ...full, id: Number(id) }, new Date().toISOString());
    const steam = (stores.results ?? []).filter((s) => s.store_id === STEAM_STORE_ID).map((s) => steamAppIdFromUrl(s.url)).find(Boolean);
    if (steam) {
      g.externalIds.steamAppId = steam;
      g.coverUrl = steamCoverUrl(steam);
    }
    // Conserva lo que traía la búsqueda si la ficha llega incompleta.
    return {
      ...g,
      backdropUrl: g.backdropUrl ?? game.backdropUrl,
      genres: g.genres.length ? g.genres : game.genres,
      tags: g.tags.length ? g.tags : game.tags,
      platforms: g.platforms.length ? g.platforms : game.platforms,
      releaseDate: g.releaseDate ?? game.releaseDate,
      estimatedHours: g.estimatedHours ?? game.estimatedHours,
    };
  }

  /** Comprueba la clave con una consulta mínima. */
  async test(signal?: AbortSignal): Promise<void> {
    await this.get('/games', { page_size: '1' }, signal);
  }
}
