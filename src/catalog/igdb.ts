import { cleanDescription, LIMITS } from '../domain/catalogGame';
import { titleKey } from '../domain/library';
import type { CatalogGame, TimeToBeat } from '../domain/types';
import { httpFetch } from '../platform';
import { CatalogUnavailableError, type CatalogProvider } from './provider';

/**
 * IGDB (API v4): catálogo principal (búsqueda y metadatos) y tiempos para completar un juego
 * («time to beat»).
 * Se autentica con una aplicación de Twitch (Client ID + Client Secret) mediante el flujo
 * client_credentials; el token dura ~60 días y se renueva solo.
 */
const API = 'https://api.igdb.com/v4';
const TOKEN_URL = 'https://id.twitch.tv/oauth2/token';
/** Fuente «Steam» en external_games (external_game_source y el antiguo category). */
const STEAM_SOURCE = 1;
/** Límite de IGDB: 4 peticiones por segundo. */
const MIN_GAP_MS = 260;

export interface IgdbCredentials {
  clientId: string;
  clientSecret: string;
}

export interface StoredToken {
  token: string;
  /** Milisegundos epoch. */
  expiresAt: number;
}

export interface TokenStore {
  load(): Promise<StoredToken | null>;
  save(t: StoredToken | null): Promise<void>;
}

export class IgdbError extends CatalogUnavailableError {
  constructor(
    readonly kind: 'credentials' | 'network' | 'http' | 'rate',
    message: string,
  ) {
    super(message);
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const quote = (s: string) => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
const toHours = (sec: unknown) => (typeof sec === 'number' && sec > 0 ? Math.round((sec / 3600) * 10) / 10 : null);

export function parseTimeToBeat(rows: unknown, now = new Date()): TimeToBeat | null {
  const r = Array.isArray(rows) ? (rows[0] as Record<string, unknown> | undefined) : undefined;
  if (!r) return null;
  const t: TimeToBeat = {
    hastily: toHours(r.hastily),
    normally: toHours(r.normally),
    completely: toHours(r.completely),
    count: typeof r.count === 'number' ? r.count : null,
    fetchedAt: now.toISOString(),
  };
  return t.hastily ?? t.normally ?? t.completely ? t : null;
}

/** Elige el juego de IGDB con el mismo título (y año, si hay varios). */
export function pickByTitle(rows: unknown, g: Pick<CatalogGame, 'title' | 'releaseDate'>): number | null {
  if (!Array.isArray(rows)) return null;
  const key = titleKey(g.title);
  const same = rows.filter((r) => typeof r?.id === 'number' && typeof r?.name === 'string' && titleKey(r.name) === key);
  if (same.length <= 1) return same[0]?.id ?? null;
  const year = g.releaseDate ? Number(g.releaseDate.slice(0, 4)) : null;
  const byYear = year ? same.find((r) => typeof r.first_release_date === 'number' && new Date(r.first_release_date * 1000).getUTCFullYear() === year) : null;
  return (byYear ?? same[0]).id;
}

export function pickSteam(rows: unknown): number | null {
  if (!Array.isArray(rows)) return null;
  const hit = rows.find((r) => typeof r?.game === 'number' && (r.external_game_source === STEAM_SOURCE || r.category === STEAM_SOURCE));
  return hit?.game ?? null;
}

export class Igdb {
  private token: StoredToken | null = null;
  private tokenLoaded = false;
  private last = 0;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly creds: IgdbCredentials,
    private readonly store: TokenStore,
    private readonly now: () => number = Date.now,
  ) {}

  private async newToken(): Promise<StoredToken> {
    const url = new URL(TOKEN_URL);
    url.searchParams.set('client_id', this.creds.clientId);
    url.searchParams.set('client_secret', this.creds.clientSecret);
    url.searchParams.set('grant_type', 'client_credentials');
    let res: Response;
    try {
      res = await httpFetch(url, { method: 'POST' });
    } catch {
      throw new IgdbError('network', 'no se pudo contactar con Twitch');
    }
    if (res.status === 400 || res.status === 401 || res.status === 403)
      throw new IgdbError('credentials', 'Twitch no aceptó el Client ID o el Client Secret');
    if (!res.ok) throw new IgdbError('http', `Twitch respondió ${res.status}`);
    const body = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!body.access_token) throw new IgdbError('http', 'Twitch no devolvió un token');
    const t = { token: body.access_token, expiresAt: this.now() + (body.expires_in ?? 3600) * 1000 };
    this.token = t;
    await this.store.save(t).catch(() => {});
    return t;
  }

  private async validToken(): Promise<StoredToken> {
    if (!this.tokenLoaded) {
      this.tokenLoaded = true;
      this.token = await this.store.load().catch(() => null);
    }
    // Se renueva con un día de margen.
    if (this.token && this.token.expiresAt - this.now() > 86_400_000) return this.token;
    return this.newToken();
  }

  /** Peticiones en serie, separadas lo justo para no pasar de 4 por segundo. */
  query(endpoint: string, body: string, signal?: AbortSignal): Promise<unknown> {
    const run = async () => {
      for (let attempt = 0; ; attempt++) {
        signal?.throwIfAborted();
        const gap = this.last + MIN_GAP_MS - this.now();
        if (gap > 0) await wait(gap);
        signal?.throwIfAborted();
        this.last = this.now();
        const t = await this.validToken();
        let res: Response;
        try {
          res = await httpFetch(`${API}/${endpoint}`, {
            method: 'POST',
            headers: { 'Client-ID': this.creds.clientId, Authorization: `Bearer ${t.token}`, Accept: 'application/json' },
            body,
            signal,
          });
        } catch (e) {
          if ((e as Error).name === 'AbortError') throw e;
          throw new IgdbError('network', 'no se pudo contactar con IGDB');
        }
        if (res.ok) return res.json();
        if (res.status === 401 && attempt === 0) {
          // Token caducado o revocado: se pide otro una vez.
          this.token = null;
          await this.store.save(null).catch(() => {});
          continue;
        }
        if (res.status === 429 && attempt < 3) {
          await wait(1000 * (attempt + 1));
          continue;
        }
        if (res.status === 401 || res.status === 403) throw new IgdbError('credentials', 'IGDB rechazó las credenciales');
        throw new IgdbError(res.status === 429 ? 'rate' : 'http', `IGDB respondió ${res.status}`);
      }
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  /** Comprueba las credenciales (pide un token nuevo y hace una consulta mínima). */
  async test() {
    this.token = null;
    this.tokenLoaded = true;
    await this.newToken();
    await this.query('games', 'fields id; limit 1;');
  }

  /** Id de IGDB del juego: el ya guardado, por Steam AppID o por título exacto. */
  async findGameId(g: CatalogGame): Promise<number | null> {
    if (g.externalIds.igdbGameId) return Number(g.externalIds.igdbGameId);
    const appId = g.externalIds.steamAppId;
    if (appId && /^\d+$/.test(appId)) {
      const id = pickSteam(await this.query('external_games', `fields game,external_game_source,category; where uid = ${quote(appId)}; limit 20;`));
      if (id) return id;
    }
    const rows = await this.query('games', `search ${quote(g.title.slice(0, 120))}; fields id,name,first_release_date; limit 20;`);
    return pickByTitle(rows, g);
  }

  /** Ficha actual y tiempos de varios juegos, en dos consultas por cada 500. Los que IGDB no devuelve no aparecen. */
  async records(ids: number[], signal?: AbortSignal): Promise<Map<number, CatalogGame>> {
    const out = new Map<number, CatalogGame>();
    const clean = [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))];
    for (let i = 0; i < clean.length; i += 500) {
      const list = clean.slice(i, i + 500).join(',');
      const games = await this.query('games', `fields ${GAME_FIELDS}; where id = (${list}); limit 500;`, signal);
      const times = await this.query('game_time_to_beats', `fields game_id,hastily,normally,completely,count; where game_id = (${list}); limit 500;`, signal);
      for (const r of Array.isArray(games) ? games : []) {
        const g = igdbToGame(r);
        if (g) out.set(r.id, { ...g, timeToBeat: parseTimeToBeat((Array.isArray(times) ? times : []).filter((t) => t?.game_id === r.id)) });
      }
    }
    return out;
  }

  async timeToBeat(igdbGameId: number, signal?: AbortSignal): Promise<TimeToBeat | null> {
    return parseTimeToBeat(
      await this.query('game_time_to_beats', `fields game_id,hastily,normally,completely,count; where game_id = ${Math.trunc(igdbGameId)};`, signal),
    );
  }

  /**
   * Datos de IGDB para un juego: su id y sus tiempos. timeToBeat null = IGDB no tiene tiempos;
   * devuelve null si no se encontró el juego.
   */
  async lookup(g: CatalogGame): Promise<{ igdbGameId: string; timeToBeat: TimeToBeat | null } | null> {
    const id = await this.findGameId(g);
    if (!id) return null;
    return { igdbGameId: String(id), timeToBeat: await this.timeToBeat(id) };
  }
}

/* ---------- Catálogo ---------- */

/** Campos de juego que se piden en búsquedas y fichas (con expansión de referencias). */
export const GAME_FIELDS = [
  'name',
  'slug',
  'summary',
  'first_release_date',
  'cover.image_id',
  'artworks.image_id',
  'screenshots.image_id',
  'genres.name',
  'themes.name',
  'game_modes.name',
  'player_perspectives.name',
  'platforms.name',
  'involved_companies.developer',
  'involved_companies.company.name',
  'external_games.uid',
  'external_games.external_game_source',
  'external_games.category',
  'game_type.type',
  'total_rating',
  'total_rating_count',
  'game_status.status',
].join(',');

/** Tipos que no son un juego en sí (DLC, packs, mods…): se ocultan en la búsqueda. */
const HIDDEN_TYPES = ['dlc', 'bundle', 'mod', 'episode', 'season', 'pack', 'update'];

export const igdbImage = (imageId: string, size: 'cover_big_2x' | 'screenshot_med' | 'screenshot_big' | '1080p') =>
  `https://images.igdb.com/igdb/image/upload/t_${size}/${encodeURIComponent(imageId)}.jpg`;

type Named = { name?: unknown };
interface IgdbGameRow {
  id: number;
  name?: unknown;
  slug?: unknown;
  summary?: unknown;
  first_release_date?: unknown;
  cover?: { image_id?: unknown };
  artworks?: { image_id?: unknown }[];
  screenshots?: { image_id?: unknown }[];
  genres?: Named[];
  themes?: Named[];
  game_modes?: Named[];
  player_perspectives?: Named[];
  platforms?: Named[];
  involved_companies?: { developer?: unknown; company?: Named }[];
  external_games?: { uid?: unknown; external_game_source?: unknown; category?: unknown }[];
  game_type?: { type?: unknown };
  total_rating?: unknown;
  total_rating_count?: unknown;
  game_status?: { status?: unknown };
}

const names = (list: Named[] | undefined, max: number) => {
  const out: string[] = [];
  for (const x of Array.isArray(list) ? list : []) {
    const n = typeof x?.name === 'string' ? x.name.trim() : '';
    if (n && !out.includes(n)) out.push(n.slice(0, 80));
    if (out.length >= max) break;
  }
  return out;
};
const imageId = (x: { image_id?: unknown } | undefined) => (typeof x?.image_id === 'string' && /^[\w-]+$/.test(x.image_id) ? x.image_id : null);

export function isPlayableType(r: { game_type?: { type?: unknown } }): boolean {
  const t = typeof r.game_type?.type === 'string' ? r.game_type.type.toLowerCase() : '';
  return !HIDDEN_TYPES.some((h) => t.includes(h));
}

/** Nota de IGDB redondeada a una cifra decimal; null si no tiene. */
export function igdbRatingOf(r: { total_rating?: unknown; total_rating_count?: unknown }): Pick<CatalogGame, 'igdbRating' | 'igdbRatingCount'> {
  const rating = typeof r.total_rating === 'number' ? Math.round(r.total_rating * 10) / 10 : null;
  return { igdbRating: rating, ...(typeof r.total_rating_count === 'number' ? { igdbRatingCount: r.total_rating_count } : {}) };
}

/** Marca de tiempo Unix en segundos → YYYY-MM-DD. */
const igdbDate = (ts: unknown) => (typeof ts === 'number' && ts ? new Date(ts * 1000).toISOString().slice(0, 10) : null);

export function igdbToGame(raw: unknown, fetchedAt = new Date().toISOString()): CatalogGame | null {
  const r = raw as IgdbGameRow;
  if (!r || typeof r.id !== 'number' || typeof r.name !== 'string' || !r.name.trim()) return null;
  const steam = (r.external_games ?? []).find(
    (x) => (x?.external_game_source === STEAM_SOURCE || x?.category === STEAM_SOURCE) && typeof x.uid === 'string' && /^\d+$/.test(x.uid),
  );
  const cover = imageId(r.cover);
  const back = imageId(r.artworks?.[0]) ?? imageId(r.screenshots?.[0]);
  return {
    id: `igdb-${r.id}`,
    title: r.name.trim().slice(0, LIMITS.title),
    coverUrl: cover ? igdbImage(cover, 'cover_big_2x') : null,
    backdropUrl: back ? igdbImage(back, 'screenshot_big') : null,
    genres: names(r.genres, LIMITS.list),
    tags: [...names(r.themes, LIMITS.tags), ...names(r.game_modes, LIMITS.tags), ...names(r.player_perspectives, LIMITS.tags)].slice(0, LIMITS.tags),
    developers: names(
      (r.involved_companies ?? []).filter((c) => c?.developer === true).map((c) => c.company ?? {}),
      LIMITS.list,
    ),
    description: cleanDescription(r.summary),
    releaseDate: igdbDate(r.first_release_date),
    estimatedHours: null,
    ...igdbRatingOf(r),
    // IGDB rara vez lo rellena: solo se apunta el sí; el no lo da Steam.
    ...(typeof r.game_status?.status === 'string' && /early access/i.test(r.game_status.status) ? { earlyAccess: true } : {}),
    platforms: names(r.platforms, LIMITS.list),
    externalIds: {
      igdbGameId: String(r.id),
      ...(typeof r.slug === 'string' && r.slug ? { igdbId: r.slug.slice(0, LIMITS.id) } : {}),
      ...(steam ? { steamAppId: steam.uid as string } : {}),
    },
    source: 'igdb',
    fetchedAt,
  };
}

/** IGDB como proveedor de catálogo para «Añadir juego». */
export class IgdbCatalog implements CatalogProvider {
  readonly id = 'igdb';
  readonly attribution = { label: 'IGDB', url: 'https://www.igdb.com/' };

  constructor(readonly client: Igdb) {}

  async search(query: string, signal?: AbortSignal): Promise<CatalogGame[]> {
    const rows = await this.client.query(
      'games',
      `search ${quote(query.slice(0, 120))}; fields ${GAME_FIELDS}; where version_parent = null; limit 25;`,
      signal,
    );
    const out: CatalogGame[] = [];
    for (const r of Array.isArray(rows) ? rows : []) {
      if (!isPlayableType(r)) continue;
      const g = igdbToGame(r);
      if (g) out.push(g);
    }
    return out.slice(0, 20);
  }

  /** Ficha completa de un juego por su id de IGDB. */
  async byId(id: number, signal?: AbortSignal): Promise<CatalogGame | null> {
    const rows = await this.client.query('games', `fields ${GAME_FIELDS}; where id = ${Math.trunc(id)};`, signal);
    return Array.isArray(rows) ? igdbToGame(rows[0]) : null;
  }

  /** Añade los tiempos al juego elegido (la búsqueda ya trae el resto de la ficha). */
  async details(g: CatalogGame, signal?: AbortSignal): Promise<CatalogGame> {
    const id = Number(g.externalIds.igdbGameId);
    if (!id) return g;
    return { ...g, timeToBeat: await this.client.timeToBeat(id, signal) };
  }
}

/**
 * Ficha de IGDB aplicada a un juego que ya está en la biblioteca: se toman sus metadatos, pero se
 * conservan el id interno, la carátula, la imagen de fondo y el logo (pueden ser elección del
 * usuario), el playtime de RAWG como respaldo de la duración y los identificadores de otras fuentes.
 */
export function mergeIgdbGame(old: CatalogGame, fresh: CatalogGame): CatalogGame {
  return {
    ...fresh,
    id: old.id,
    coverUrl: old.coverUrl ?? fresh.coverUrl,
    backdropUrl: old.backdropUrl ?? fresh.backdropUrl,
    ...(old.logoUrl !== undefined ? { logoUrl: old.logoUrl } : {}),
    estimatedHours: old.estimatedHours,
    description: fresh.description ?? old.description,
    releaseDate: fresh.releaseDate ?? old.releaseDate,
    genres: fresh.genres.length ? fresh.genres : old.genres,
    tags: fresh.tags.length ? fresh.tags : old.tags,
    developers: fresh.developers.length ? fresh.developers : old.developers,
    platforms: fresh.platforms.length ? fresh.platforms : old.platforms,
    externalIds: { ...old.externalIds, ...fresh.externalIds },
  };
}

const GAP_FIELDS = ['coverUrl', 'backdropUrl', 'description', 'releaseDate', 'genres', 'tags', 'developers', 'platforms'] as const;
const isEmpty = (v: unknown) => v == null || (Array.isArray(v) && v.length === 0);

/** Si a la ficha le falta algo que IGDB podría tener más adelante (duración, nota, carátula, géneros…). */
export const hasGaps = (g: CatalogGame) =>
  g.timeToBeat?.normally == null || g.igdbRating == null || !g.externalIds.steamAppId || GAP_FIELDS.some((k) => isEmpty(g[k]));

/** Lo que IGDB aporta a los huecos de una ficha, sin cambiar nada de lo que ya tiene. null = nada nuevo. */
export function fillGaps(old: CatalogGame, fresh: CatalogGame): Partial<CatalogGame> | null {
  const patch: Partial<CatalogGame> = {};
  for (const k of GAP_FIELDS) if (isEmpty(old[k]) && !isEmpty(fresh[k])) Object.assign(patch, { [k]: fresh[k] });
  // Unos tiempos parciales (solo historia, p. ej.) se cambian cuando ya hay duración normal.
  if (fresh.timeToBeat && (!old.timeToBeat || (old.timeToBeat.normally == null && fresh.timeToBeat.normally != null))) patch.timeToBeat = fresh.timeToBeat;
  if (old.igdbRating == null && fresh.igdbRating != null) {
    patch.igdbRating = fresh.igdbRating;
    if (fresh.igdbRatingCount != null) patch.igdbRatingCount = fresh.igdbRatingCount;
  }
  const steamAppId = fresh.externalIds.steamAppId;
  if (!old.externalIds.steamAppId && steamAppId) patch.externalIds = { steamAppId };
  // Con Steam, el acceso anticipado lo decide Steam.
  if (old.earlyAccess === undefined && fresh.earlyAccess && !old.externalIds.steamAppId && !steamAppId) patch.earlyAccess = true;
  return Object.keys(patch).length ? patch : null;
}
