import type { CatalogGame, CatalogSource, ExternalIds, TimeToBeat } from './types';

export const LIMITS = { title: 300, list: 30, tags: 20, description: 4000, url: 1000, id: 40 } as const;

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const strList = (v: unknown, max: number) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim().slice(0, 100)).slice(0, max) : [];
const httpsUrl = (v: unknown) => (typeof v === 'string' && /^https:\/\//.test(v) && v.length <= LIMITS.url ? v : null);

/** Recorta y limpia una descripción en texto plano. */
export function cleanDescription(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!t) return null;
  return t.length > LIMITS.description ? t.slice(0, LIMITS.description - 1).trimEnd() + '…' : t;
}

const hours = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 100000 ? v : null);

function parseTimeToBeat(raw: unknown): TimeToBeat | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw as Record<string, unknown>;
  const out: TimeToBeat = {
    hastily: hours(t.hastily),
    normally: hours(t.normally),
    completely: hours(t.completely),
    count: typeof t.count === 'number' && t.count >= 0 ? Math.round(t.count) : null,
    fetchedAt: typeof t.fetchedAt === 'string' ? t.fetchedAt.slice(0, 40) : '',
  };
  return out;
}

/**
 * Construye un CatalogGame a partir de datos guardados (archivo local o copias antiguas), con valores
 * por defecto para campos que no existían y adaptando el formato anterior: antes `rawgId` guardaba
 * el slug que da Wikidata; ahora ese valor va en `rawgSlug` y `rawgId` es el id numérico de RAWG.
 */
export function normalizeGame(raw: Record<string, unknown>, fallbackId: string): CatalogGame {
  const x = (raw.externalIds && typeof raw.externalIds === 'object' ? raw.externalIds : {}) as Record<string, unknown>;
  const ext: ExternalIds = {};
  for (const k of ['wikidataId', 'steamAppId', 'igdbId', 'rawgId', 'rawgSlug', 'igdbGameId', 'sgdbId'] as const) {
    const v = str(x[k], LIMITS.id);
    if (v) ext[k] = v;
  }
  if (ext.rawgId && !/^\d+$/.test(ext.rawgId)) {
    ext.rawgSlug ??= ext.rawgId;
    delete ext.rawgId;
  }
  const source: CatalogSource = raw.source === 'manual' || raw.source === 'rawg' || raw.source === 'igdb' ? raw.source : 'wikidata';
  return {
    id: str(raw.id, 120) ?? fallbackId,
    title: str(raw.title, LIMITS.title) ?? fallbackId,
    coverUrl: httpsUrl(raw.coverUrl),
    backdropUrl: httpsUrl(raw.backdropUrl),
    genres: strList(raw.genres, LIMITS.list),
    tags: strList(raw.tags, LIMITS.tags),
    developers: strList(raw.developers, LIMITS.list),
    description: cleanDescription(raw.description),
    releaseDate: typeof raw.releaseDate === 'string' && /^\d{4}(-\d{2}(-\d{2})?)?$/.test(raw.releaseDate) ? raw.releaseDate : null,
    estimatedHours: typeof raw.estimatedHours === 'number' && raw.estimatedHours >= 0 ? raw.estimatedHours : null,
    platforms: strList(raw.platforms, LIMITS.list),
    ...(raw.timeToBeat !== undefined ? { timeToBeat: parseTimeToBeat(raw.timeToBeat) } : {}),
    ...(typeof raw.earlyAccess === 'boolean' ? { earlyAccess: raw.earlyAccess } : {}),
    ...(raw.logoUrl !== undefined ? { logoUrl: httpsUrl(raw.logoUrl) } : {}),
    ...(raw.igdbRating !== undefined
      ? { igdbRating: typeof raw.igdbRating === 'number' && raw.igdbRating >= 0 && raw.igdbRating <= 100 ? raw.igdbRating : null }
      : {}),
    ...(typeof raw.igdbRatingCount === 'number' && raw.igdbRatingCount >= 0 ? { igdbRatingCount: Math.round(raw.igdbRatingCount) } : {}),
    externalIds: ext,
    source,
    fetchedAt: typeof raw.fetchedAt === 'string' ? raw.fetchedAt.slice(0, 40) : '',
  };
}
