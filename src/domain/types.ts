/**
 * Modelo de dominio de Playtrail.
 *
 * Se separan los metadatos de catálogo (CatalogGame) de la información personal (LibraryEntry).
 * Mientras no exista un escritor de catálogo confiable, cada registro de biblioteca guarda una
 * copia privada de los metadatos en `game` (ver docs en README: «Modelo de datos»).
 */

export const STATUSES = ['playing', 'backlog', 'completed', 'abandoned'] as const;
export type Status = (typeof STATUSES)[number];

export const PRIORITIES = ['low', 'medium', 'high'] as const;
export type Priority = (typeof PRIORITIES)[number];

export type Rating = 1 | 2 | 3 | 4 | 5;

/** Origen de los metadatos de un juego. */
export type CatalogSource = 'igdb' | 'rawg' | 'wikidata' | 'manual';

export interface ExternalIds {
  wikidataId?: string;
  steamAppId?: string;
  /** Slug de IGDB (lo da IGDB y también Wikidata P5794). */
  igdbId?: string;
  /** Identificador numérico original de RAWG. */
  rawgId?: string;
  /** Slug de RAWG (lo da RAWG y también Wikidata P9968). */
  rawgSlug?: string;
  /** Identificador numérico de IGDB (API v4). */
  igdbGameId?: string;
  /** Identificador de juego en SteamGridDB. */
  sgdbId?: string;
}

/** Tiempos para completar un juego según IGDB, en horas. */
export interface TimeToBeat {
  /** Solo la historia, deprisa. */
  hastily: number | null;
  /** Partida normal. */
  normally: number | null;
  /** Al 100 %. */
  completely: number | null;
  /** Número de personas que han enviado su tiempo. */
  count: number | null;
  /** Momento de la consulta (ISO). */
  fetchedAt: string;
}

export interface CatalogGame {
  /** Identificador interno estable: `igdb-123` (IGDB), `rawg-123` (RAWG), `wd-Q123` (Wikidata) o `m-<id>` (alta manual). */
  id: string;
  title: string;
  /** Carátula vertical (2:3), p. ej. la oficial de Steam. */
  coverUrl: string | null;
  /** Imagen horizontal de respaldo (RAWG); se recorta a 2:3 si no hay carátula. */
  backdropUrl: string | null;
  genres: string[];
  tags: string[];
  developers: string[];
  /** Descripción en texto plano (sin HTML). */
  description: string | null;
  /** Fecha ISO (YYYY, YYYY-MM o YYYY-MM-DD), con la precisión que dé la fuente. */
  releaseDate: string | null;
  /** Duración estimada en horas para completar el juego (playtime de RAWG). NO son horas jugadas. */
  estimatedHours: number | null;
  /** Tiempos de IGDB; si existen, mandan sobre estimatedHours. null = consultado y sin datos. */
  timeToBeat?: TimeToBeat | null;
  /**
   * Nota de IGDB (0–100, crítica y usuarios) y número de votos. undefined = sin consultar;
   * null = IGDB no la tiene. Sirve para el Backlog, donde aún no hay valoración propia.
   */
  igdbRating?: number | null;
  igdbRatingCount?: number;
  /**
   * En acceso anticipado. Manda Steam (género 70), que se vuelve a mirar mientras siga en true;
   * sin Steam, lo que diga IGDB. undefined = sin comprobar.
   */
  earlyAccess?: boolean;
  /** Logo transparente elegido (SteamGridDB) para el mural; manda sobre el de Steam. */
  logoUrl?: string | null;
  platforms: string[];
  externalIds: ExternalIds;
  source: CatalogSource;
  /** Momento en que se obtuvieron los metadatos (ISO). Permite actualizarlos en el futuro. */
  fetchedAt: string;
}

export interface LibraryEntry {
  gameId: string;
  status: Status;
  /** null = sin valorar (distinto de 3/5). */
  rating: Rating | null;
  /** Horas efectivamente jugadas. null = sin registrar. */
  hoursPlayed: number | null;
  priority: Priority | null;
  /** Marcado por el usuario: es para jugarlo entre dos. En el Backlog va en su propia sección. */
  forTwo?: boolean;
  createdAt: number;
  updatedAt: number;
  game: CatalogGame;
}

export type ThemePref = 'system' | 'light' | 'dark';
export type PaletteId = 'sobrio' | 'calido' | 'nocturno' | 'amarillo';
/**
 * estimated = duración, de más larga a más corta; shortest = de más corta a más larga;
 * priority = prioridad del Backlog, de alta a baja.
 */
export type SortKey = 'recent' | 'title' | 'rating' | 'hours' | 'estimated' | 'shortest' | 'priority';
export const SORT_KEYS: readonly SortKey[] = ['recent', 'title', 'rating', 'hours', 'estimated', 'shortest', 'priority'];
export type RatingFilter = '' | '5' | '4' | '3' | 'none';

export interface Preferences {
  theme: ThemePref;
  palette: PaletteId;
  sort: SortKey;
  status: Status | 'all';
  genre: string;
  priority: Priority | '';
  rating: RatingFilter;
  /** Secciones plegadas de la biblioteca; `forTwo` es la parte «Para dos» del Backlog. */
  collapsed: Partial<Record<Status | 'forTwo', boolean>>;
}

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'system',
  palette: 'sobrio',
  sort: 'recent',
  status: 'all',
  genre: '',
  priority: '',
  rating: '',
  collapsed: {},
};

export const STATUS_META: Record<Status, { one: string; many: string; key: string; icon: string }> = {
  playing: { one: 'Jugando', many: 'Jugando', key: 'j', icon: 'M8.5 6.2v11.6l9-5.8z' },
  backlog: { one: 'Backlog', many: 'Backlog', key: 'p', icon: 'M7.5 4.5h9v15l-4.5-3.3-4.5 3.3z' },
  completed: { one: 'Completado', many: 'Completados', key: 'c', icon: 'M5.5 12.5l4 4 9-9.5' },
  abandoned: { one: 'Abandonado', many: 'Abandonados', key: 'a', icon: 'M7.5 7.5l9 9M16.5 7.5l-9 9' },
};

/** Orden de las opciones en el alta (el diseño pone primero Backlog, el valor por defecto). */
export const ADD_STATUS_ORDER: Status[] = ['backlog', 'playing', 'completed', 'abandoned'];

export const PRIORITY_LABEL: Record<Priority, string> = { low: 'Baja', medium: 'Media', high: 'Alta' };

export function isStatus(v: unknown): v is Status {
  return typeof v === 'string' && (STATUSES as readonly string[]).includes(v);
}
export function isPriority(v: unknown): v is Priority {
  return typeof v === 'string' && (PRIORITIES as readonly string[]).includes(v);
}
export function isRating(v: unknown): v is Rating {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 5;
}
