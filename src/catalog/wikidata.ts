import type { CatalogGame, ExternalIds } from '../domain/types';
import { CatalogUnavailableError, type CatalogProvider } from './provider';
import { httpFetch } from '../platform';

/**
 * Catálogo basado en Wikidata (CC0, sin clave, CORS abierto con origin=*).
 * Carátulas: si el juego tiene Steam AppID, se usa la imagen vertical pública del CDN de Steam.
 *
 * Propiedades utilizadas (verificadas): P31 instancia de, P136 género, P577 fecha de publicación,
 * P400 plataforma, P1733 Steam AppID, P5794 IGDB ID (slug), P9968 RAWG (slug).
 */
const API = 'https://www.wikidata.org/w/api.php';
const VIDEO_GAME = 'Q7889';
const LANGS = 'es|mul|en';

export const steamCoverUrl = (appId: string) =>
  `https://shared.steamstatic.com/store_item_assets/steam/apps/${encodeURIComponent(appId)}/library_600x900.jpg`;

type Snak = { mainsnak?: { datavalue?: { value?: unknown } }; rank?: string };
type Entity = {
  id: string;
  missing?: string;
  labels?: Record<string, { value: string }>;
  claims?: Record<string, Snak[]>;
};

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new DOMException('Aborted', 'AbortError'));
    });
  });

/** Caché en memoria de respuestas: evita repetir peticiones al borrar y reescribir. */
const cache = new Map<string, unknown>();

async function api(params: Record<string, string>, signal?: AbortSignal): Promise<any> {
  const url = new URL(API);
  for (const [k, v] of Object.entries({ ...params, format: 'json', origin: '*', maxlag: '5' })) url.searchParams.set(k, v);
  const key = url.toString();
  if (cache.has(key)) return cache.get(key);
  // Hasta 3 intentos con espera creciente si el servicio limita la frecuencia (429) o está ocupado.
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      // Identificación recomendada por Wikimedia para clientes de API.
      res = await httpFetch(url, { signal, headers: { 'Api-User-Agent': 'Playtrail/0.1 (biblioteca personal de videojuegos)' } });
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      throw new CatalogUnavailableError('sin conexión con el catálogo');
    }
    const retryable = res.status === 429 || res.status >= 500;
    if (res.ok) {
      const data = await res.json();
      if (data.error?.code === 'maxlag' && attempt < 2) {
        await wait(1000 * (attempt + 1), signal);
        continue;
      }
      if (data.error) throw new CatalogUnavailableError(data.error.info ?? 'error del catálogo');
      if (cache.size > 200) cache.delete(cache.keys().next().value!);
      cache.set(key, data);
      return data;
    }
    if (!retryable || attempt >= 2)
      throw new CatalogUnavailableError(
        res.status === 429 ? 'el catálogo está limitando las consultas; espera unos segundos' : `el catálogo respondió ${res.status}`,
      );
    const ra = Number(res.headers.get('retry-after'));
    await wait(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 5) * 1000 : 800 * (attempt + 1), signal);
  }
}

function label(e: Entity | undefined): string | null {
  if (!e?.labels) return null;
  for (const l of ['es', 'mul', 'en']) if (e.labels[l]) return e.labels[l].value;
  const any = Object.values(e.labels)[0];
  return any ? any.value : null;
}

function claimValues(e: Entity, prop: string): unknown[] {
  return (e.claims?.[prop] ?? [])
    .filter((c) => c.rank !== 'deprecated')
    .map((c) => c.mainsnak?.datavalue?.value)
    .filter((v) => v !== undefined);
}
const itemIds = (e: Entity, prop: string) =>
  claimValues(e, prop)
    .map((v) => (v as { id?: string }).id)
    .filter((x): x is string => !!x);
const firstString = (e: Entity, prop: string) => {
  const v = claimValues(e, prop).find((x) => typeof x === 'string');
  return typeof v === 'string' ? v : undefined;
};

/** Primera fecha de publicación con la precisión disponible (año, mes o día). */
function releaseDate(e: Entity): string | null {
  const dates = claimValues(e, 'P577')
    .map((v) => v as { time?: string; precision?: number })
    .filter((v) => typeof v.time === 'string' && v.time.startsWith('+'))
    .map((v) => {
      const iso = v.time!.slice(1, 11);
      const p = v.precision ?? 9;
      return p >= 11 ? iso : p === 10 ? iso.slice(0, 7) : iso.slice(0, 4);
    })
    .sort();
  return dates[0] ?? null;
}

async function getEntities(ids: string[], props: string, signal?: AbortSignal): Promise<Record<string, Entity>> {
  const out: Record<string, Entity> = {};
  for (let i = 0; i < ids.length; i += 50) {
    const data = await api({ action: 'wbgetentities', ids: ids.slice(i, i + 50).join('|'), props, languages: LANGS }, signal);
    Object.assign(out, data.entities ?? {});
  }
  return out;
}

export class WikidataCatalog implements CatalogProvider {
  readonly id = 'wikidata';
  readonly attribution = { label: 'Wikidata', url: 'https://www.wikidata.org/' };

  async search(query: string, signal?: AbortSignal): Promise<CatalogGame[]> {
    const q = query.trim();
    if (!q) return [];
    const isGame = (e: Entity | undefined): e is Entity => !!e && !e.missing && itemIds(e, 'P31').includes(VIDEO_GAME);

    // 1) Búsqueda por prefijo en etiquetas y alias (rápida y tolerante a escribir a medias).
    const prefix = await api({ action: 'wbsearchentities', search: q, language: 'es', uselang: 'es', type: 'item', limit: '30' }, signal);
    const ids: string[] = [];
    for (const r of prefix.search ?? []) if (!ids.includes(r.id)) ids.push(r.id);
    const ents = ids.length ? await getEntities(ids, 'labels|claims', signal) : {};
    let games = ids.map((id) => ents[id]).filter(isGame);

    // 2) Solo si hay pocos resultados: texto completo filtrado a videojuegos (encuentra títulos por
    //    palabras sueltas). Es complementaria y a veces está saturada, así que sus fallos se ignoran.
    if (games.length < 3) {
      const extra = await api({ action: 'query', list: 'search', srsearch: `${q} haswbstatement:P31=${VIDEO_GAME}`, srlimit: '10', srnamespace: '0' }, signal)
        .then((r) => ((r?.query?.search ?? []) as { title: string }[]).map((x) => x.title).filter((id) => !ids.includes(id)))
        .catch((e) => {
          if ((e as Error).name === 'AbortError') throw e;
          return [] as string[];
        });
      if (extra.length) {
        const more = await getEntities(extra, 'labels|claims', signal);
        games = games.concat(extra.map((id) => more[id]).filter(isGame));
      }
    }
    return this.toGames(games.slice(0, 10), signal);
  }

  /** Convierte entidades de videojuego en juegos de catálogo (con etiquetas de géneros y plataformas). */
  private async toGames(top: Entity[], signal?: AbortSignal): Promise<CatalogGame[]> {
    if (!top.length) return [];
    // Etiquetas de géneros y plataformas agrupadas en lotes de 50.
    const refIds = new Set<string>();
    for (const e of top) for (const p of ['P136', 'P400']) for (const x of itemIds(e, p)) refIds.add(x);
    const refs = refIds.size ? await getEntities([...refIds], 'labels', signal) : {};
    const names = (e: Entity, p: string) =>
      itemIds(e, p)
        .map((x) => label(refs[x]))
        .filter((x): x is string => !!x)
        .map((s) => s.charAt(0).toUpperCase() + s.slice(1));

    const now = new Date().toISOString();
    return top.map((e) => {
      const ext: ExternalIds = { wikidataId: e.id };
      const steam = firstString(e, 'P1733');
      const igdb = firstString(e, 'P5794');
      const rawgSlug = firstString(e, 'P9968');
      if (steam) ext.steamAppId = steam;
      if (igdb) ext.igdbId = igdb;
      if (rawgSlug) ext.rawgSlug = rawgSlug;
      return {
        id: `wd-${e.id}`,
        title: label(e) ?? e.id,
        coverUrl: steam ? steamCoverUrl(steam) : null,
        backdropUrl: null,
        genres: names(e, 'P136').slice(0, 30),
        tags: [],
        developers: [],
        description: null,
        releaseDate: releaseDate(e),
        estimatedHours: null,
        platforms: names(e, 'P400').slice(0, 30),
        externalIds: ext,
        source: 'wikidata' as const,
        fetchedAt: now,
      };
    });
  }
}
