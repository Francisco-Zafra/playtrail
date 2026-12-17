import type { CatalogGame } from '../domain/types';
import { httpFetch } from '../platform';
import type { IgdbQuery } from './discovery';
import { GAME_FIELDS, igdbToGame, pickSteam } from './igdb';

/**
 * Listas públicas de la tienda de Steam (sin cuenta ni clave), para la pestaña «Tienda de Steam»:
 * - API web oficial de la tienda (api.steampowered.com): IStoreQueryService/Query para las listas
 *   y IStoreBrowseService/GetItems para las fichas (carátulas, etiquetas, reseñas, precio, capturas).
 * - Portada pública de la tienda (store.steampowered.com/api): destacados y ofertas.
 * Son listas generales de Steam, no recomendaciones personalizadas.
 */

export interface StorePrice {
  final: string;
  original: string | null;
  discount: number;
}

export interface StoreItem {
  appId: string;
  name: string;
  /** Cápsula grande (616×353). */
  capsule: string | null;
  /** Cápsula pequeña (231×87), para las listas. */
  smallCapsule: string | null;
  header: string | null;
  /** Carátula vertical (600×900) de la biblioteca de Steam. */
  cover: string | null;
  tags: string[];
  reviews: { label: string; count: number; pct: number } | null;
  /** null si no se vende (aún no ha salido o no tiene precio en España). */
  price: StorePrice | null;
  isFree: boolean;
  earlyAccess: boolean;
  /** Fecha de lanzamiento (segundos) si Steam la da. */
  released: number | null;
  comingSoon: boolean;
  /** Texto de fecha que pone el estudio cuando no hay fecha exacta («Próximamente», «2027»…). */
  releaseText: string | null;
  screenshots: { thumb: string; full: string }[];
  description: string | null;
  developers: string[];
  /** Contenido sexual explícito (descriptores 3 y 4 de Steam): no se muestra. */
  adult: boolean;
}

export interface StoreFront {
  featured: StoreItem[];
  specials: StoreItem[];
  popularNew: StoreItem[];
  topSellers: StoreItem[];
  upcoming: StoreItem[];
  fetchedAt: number;
}

const CDN = 'https://shared.akamai.steamstatic.com/store_item_assets/';
const API = 'https://api.steampowered.com';
const CONTEXT = { language: 'spanish', country_code: 'ES' };
const DATA_REQUEST = {
  include_assets: true,
  include_release: true,
  include_reviews: true,
  include_tag_count: 6,
  include_basic_info: true,
  include_screenshots: true,
  include_all_purchase_options: true,
};
/** Orden «más vendidos» de IStoreQueryService. */
const SORT_TOP_SELLERS = 10;
/** Orden de los próximos lanzamientos más esperados (el de la portada de la tienda). */
const SORT_WISHLISTED = 12;
/** «Novedades populares»: los más vendidos que salieron en este plazo. */
const NEW_WINDOW_S = 30 * 86_400;
const LIST_SIZE = 15;
const ADULT_DESCRIPTORS = new Set([3, 4]);

type Raw = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Captura de Steam: la ruta de la API → miniatura de 600×338 y la imagen completa. */
export function screenshotUrls(filename: string): { thumb: string; full: string } {
  const full = CDN + filename;
  return { full, thumb: full.replace(/\.jpg(\?|$)/, '.600x338.jpg$1') };
}

/** Ficha de IStoreBrowseService/IStoreQueryService a StoreItem. tagNames: id → nombre en español. */
export function parseStoreItem(raw: unknown, tagNames: Map<number, string>): StoreItem | null {
  const r = raw as Raw | null;
  if (!r || r.success !== 1 || r.visible === false) return null;
  const appId = num(r.appid) ?? num(r.id);
  const name = str(r.name);
  if (appId == null || !name) return null;

  const assets = (r.assets ?? {}) as Raw;
  const fmt = str(assets.asset_url_format);
  const asset = (key: string) => {
    const f = str(assets[key]);
    return fmt && f ? CDN + fmt.replace('${FILENAME}', f) : null;
  };

  const tags = (Array.isArray(r.tags) ? (r.tags as Raw[]) : [])
    .map((t) => tagNames.get(num(t.tagid) ?? -1))
    .filter((t): t is string => !!t);

  const sum = ((r.reviews as Raw | undefined)?.summary_filtered ?? null) as Raw | null;
  const count = num(sum?.review_count);
  const label = str(sum?.review_score_label);
  const reviews = count && label ? { label, count, pct: num(sum?.percent_positive) ?? 0 } : null;

  const opt = (r.best_purchase_option ?? null) as Raw | null;
  const final = str(opt?.formatted_final_price);
  const discount = num(opt?.discount_pct) ?? 0;
  const price = final ? { final, original: discount > 0 ? str(opt?.formatted_original_price) : null, discount } : null;

  const rel = (r.release ?? {}) as Raw;
  const basic = (r.basic_info ?? {}) as Raw;
  const shots = ((r.screenshots as Raw | undefined)?.all_ages_screenshots ?? []) as Raw[];
  const descriptors = Array.isArray(r.content_descriptorids) ? (r.content_descriptorids as unknown[]) : [];

  return {
    appId: String(appId),
    name,
    capsule: asset('main_capsule'),
    smallCapsule: asset('small_capsule'),
    header: asset('header'),
    cover: asset('library_capsule'),
    tags,
    reviews,
    price,
    isFree: r.is_free === true,
    earlyAccess: r.is_early_access === true,
    released: num(rel.steam_release_date),
    comingSoon: rel.is_coming_soon === true,
    releaseText: str(rel.custom_release_date_message),
    screenshots: (Array.isArray(shots) ? shots : [])
      .map((s) => str(s?.filename))
      .filter((f): f is string => !!f)
      .map(screenshotUrls),
    description: str(basic.short_description),
    developers: (Array.isArray(basic.developers) ? (basic.developers as Raw[]) : []).map((d) => str(d?.name)).filter((d): d is string => !!d),
    adult: descriptors.some((d) => typeof d === 'number' && ADULT_DESCRIPTORS.has(d)),
  };
}

/** Los más vendidos que salieron hace menos de 30 días, en el mismo orden. */
export function pickPopularNew(rows: unknown, nowSec: number, limit = LIST_SIZE): number[] {
  const out: number[] = [];
  for (const r of Array.isArray(rows) ? (rows as Raw[]) : []) {
    const id = num(r?.appid);
    const d = num((r?.release as Raw | undefined)?.steam_release_date);
    if (id == null || d == null || d > nowSec || nowSec - d > NEW_WINDOW_S) continue;
    out.push(id);
    if (out.length >= limit) break;
  }
  return out;
}

/** Ids de una lista de la portada pública (destacados u ofertas), sin repetir. */
export function idsOf(list: unknown): number[] {
  const seen = new Set<number>();
  for (const i of Array.isArray(list) ? (list as Raw[]) : []) {
    const id = num(i?.id);
    if (id != null && i?.type !== 1) seen.add(id);
  }
  return [...seen];
}

/* ---------- Peticiones ---------- */

async function getJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const res = await httpFetch(url, { signal });
  if (!res.ok) throw new Error(`Steam respondió ${res.status}`);
  return JSON.parse(await res.text());
}

const service = (path: string, input: unknown, signal?: AbortSignal) =>
  getJson(`${API}/${path}/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`, signal).then((b) => ((b as Raw | null)?.response ?? {}) as Raw);

let tagCache: Promise<Map<number, string>> | null = null;
function tagNames(signal?: AbortSignal): Promise<Map<number, string>> {
  tagCache ??= getJson(`${API}/IStoreService/GetTagList/v1/?language=spanish`, signal)
    .then((b) => {
      const m = new Map<number, string>();
      const list = ((b as Raw | null)?.response as Raw | undefined)?.tags;
      for (const t of Array.isArray(list) ? (list as Raw[]) : [])
        if (typeof t?.tagid === 'number' && typeof t?.name === 'string') m.set(t.tagid, t.name);
      return m;
    })
    .catch((e) => {
      tagCache = null;
      throw e;
    });
  return tagCache;
}

async function getItems(ids: number[], tags: Map<number, string>, signal?: AbortSignal): Promise<StoreItem[]> {
  if (!ids.length) return [];
  const res = await service('IStoreBrowseService/GetItems', { ids: ids.map((appid) => ({ appid })), context: CONTEXT, data_request: DATA_REQUEST }, signal);
  const byId = new Map<string, StoreItem>();
  for (const raw of Array.isArray(res.store_items) ? res.store_items : []) {
    const it = parseStoreItem(raw, tags);
    if (it) byId.set(it.appId, it);
  }
  // En el orden pedido.
  return ids.map((id) => byId.get(String(id))).filter((x): x is StoreItem => !!x && !x.adult);
}

/** Del cuerpo de GetItems: AppID → acceso anticipado. Los que Steam no reconoce no aparecen. */
export function parseEarlyAccess(res: Raw): Map<string, boolean> {
  const out = new Map<string, boolean>();
  for (const r of Array.isArray(res.store_items) ? (res.store_items as Raw[]) : [])
    if (typeof r?.appid === 'number' && r.success === 1) out.set(String(r.appid), r.is_early_access === true);
  return out;
}

/** Acceso anticipado de muchos juegos a la vez (100 por petición). */
export async function steamEarlyAccessMany(appIds: string[], signal?: AbortSignal): Promise<Map<string, boolean>> {
  const ids = [...new Set(appIds.filter((a) => /^\d+$/.test(a)))].map(Number);
  const out = new Map<string, boolean>();
  for (let i = 0; i < ids.length; i += 100) {
    const res = await service('IStoreBrowseService/GetItems', { ids: ids.slice(i, i + 100).map((appid) => ({ appid })), context: CONTEXT, data_request: {} }, signal);
    for (const [k, v] of parseEarlyAccess(res)) out.set(k, v);
  }
  return out;
}

async function query(filters: Raw, sort: number, count: number, tags: Map<number, string>, signal?: AbortSignal): Promise<StoreItem[]> {
  const res = await service(
    'IStoreQueryService/Query',
    { query: { start: 0, count, sort, filters: { type_filters: { include_games: true }, ...filters } }, context: CONTEXT, data_request: DATA_REQUEST },
    signal,
  );
  return (Array.isArray(res.store_items) ? res.store_items : [])
    .map((raw) => parseStoreItem(raw, tags))
    .filter((x): x is StoreItem => !!x && !x.adult);
}

async function popularNew(tags: Map<number, string>, signal?: AbortSignal): Promise<StoreItem[]> {
  // Steam no filtra por fecha: se miran los 500 más vendidos y se quedan los recientes.
  const res = await service(
    'IStoreQueryService/Query',
    {
      query: { start: 0, count: 500, sort: SORT_TOP_SELLERS, filters: { released_only: true, type_filters: { include_games: true } } },
      context: CONTEXT,
      data_request: { include_release: true },
    },
    signal,
  );
  return getItems(pickPopularNew(res.store_items, Math.floor(Date.now() / 1000), LIST_SIZE + 5), tags, signal).then((l) => l.slice(0, LIST_SIZE));
}

async function frontPage(signal?: AbortSignal): Promise<{ featured: number[]; specials: number[] }> {
  const [featured, cats] = await Promise.all([
    getJson('https://store.steampowered.com/api/featured?cc=es&l=spanish', signal),
    getJson('https://store.steampowered.com/api/featuredcategories?cc=es&l=spanish', signal),
  ]);
  return {
    featured: idsOf((featured as Raw | null)?.featured_win),
    specials: idsOf(((cats as Raw | null)?.specials as Raw | undefined)?.items),
  };
}

/** Las listas se guardan 6 horas en memoria (Steam las cambia poco y así no se le pregunta de más). */
const TTL_MS = 6 * 3_600_000;
let cached: { at: number; p: Promise<StoreFront> } | null = null;

export function loadStoreFront(force = false): Promise<StoreFront> {
  if (cached && !force && Date.now() - cached.at < TTL_MS) return cached.p;
  const run = async (): Promise<StoreFront> => {
    const tags = await tagNames();
    const [front, newOnes, top, upcoming] = await Promise.all([
      frontPage(),
      popularNew(tags),
      query({ released_only: true }, SORT_TOP_SELLERS, LIST_SIZE, tags),
      query({ coming_soon_only: true }, SORT_WISHLISTED, LIST_SIZE, tags),
    ]);
    const [featured, specials] = await Promise.all([getItems(front.featured, tags), getItems(front.specials, tags)]);
    return { featured, specials, popularNew: newOnes, topSellers: top, upcoming, fetchedAt: Date.now() };
  };
  const p = run();
  cached = { at: Date.now(), p };
  p.catch(() => {
    if (cached?.p === p) cached = null;
  });
  return p;
}

/* ---------- Guardar en la biblioteca ---------- */

/**
 * Ficha de catálogo para un juego de la tienda: la de IGDB (buscada por su AppID de Steam) si
 * existe; si no (p. ej. un lanzamiento que IGDB aún no tiene), una ficha manual con los datos de Steam.
 */
export async function gameFromSteam(igdb: IgdbQuery | null, it: StoreItem, signal?: AbortSignal): Promise<CatalogGame> {
  if (igdb) {
    const id = pickSteam(await igdb.query('external_games', `fields game,external_game_source,category; where uid = "${it.appId}"; limit 20;`, signal));
    if (id) {
      const rows = await igdb.query('games', `fields ${GAME_FIELDS}; where id = ${Math.trunc(id)};`, signal);
      const g = Array.isArray(rows) ? igdbToGame(rows[0]) : null;
      if (g) return { ...g, coverUrl: g.coverUrl ?? it.cover, externalIds: { ...g.externalIds, steamAppId: it.appId } };
    }
  }
  return steamManualGame(it);
}

export function steamManualGame(it: StoreItem, now = new Date()): CatalogGame {
  const date = it.released && !it.comingSoon ? new Date(it.released * 1000).toISOString().slice(0, 10) : it.released ? new Date(it.released * 1000).toISOString().slice(0, 4) : null;
  return {
    id: `m-steam${it.appId}`,
    title: it.name.slice(0, 300),
    coverUrl: it.cover,
    backdropUrl: it.header,
    genres: [],
    tags: it.tags.slice(0, 20),
    developers: it.developers.slice(0, 30),
    description: it.description,
    releaseDate: date,
    estimatedHours: null,
    platforms: ['PC'],
    externalIds: { steamAppId: it.appId },
    source: 'manual',
    fetchedAt: now.toISOString(),
  };
}
