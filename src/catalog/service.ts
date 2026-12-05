import type { CatalogGame } from '../domain/types';
import { CatalogUnavailableError, type CatalogProvider } from './provider';
import { RawgCatalog, RawgError } from './rawg';
import { WikidataCatalog } from './wikidata';

export interface SearchOutcome {
  games: CatalogGame[];
  /** Proveedor que dio los resultados (para la atribución). */
  provider: CatalogProvider;
  /** Aviso si se tuvo que recurrir a la fuente alternativa. */
  notice?: string;
  /** El aviso se resuelve revisando la clave en Ajustes. */
  noticeIsKey?: boolean;
}

/**
 * Catálogo de Playtrail: RAWG como fuente principal (si hay clave) y Wikidata como alternativa
 * cuando no hay clave o RAWG falla (clave rechazada, límite de consultas, caída).
 */
export class CatalogService {
  readonly rawg: RawgCatalog | null;
  readonly wikidata = new WikidataCatalog();

  constructor(rawgKey: string | null) {
    this.rawg = rawgKey ? new RawgCatalog(rawgKey) : null;
  }

  get primary(): CatalogProvider {
    return this.rawg ?? this.wikidata;
  }

  async search(query: string, signal?: AbortSignal): Promise<SearchOutcome> {
    if (this.rawg) {
      try {
        return { games: await this.rawg.search(query, signal), provider: this.rawg };
      } catch (e) {
        if ((e as Error).name === 'AbortError' || !(e instanceof CatalogUnavailableError)) throw e;
        const games = await this.wikidata.search(query, signal);
        const kind = e instanceof RawgError ? e.kind : 'http';
        return {
          games,
          provider: this.wikidata,
          notice: `No se pudo usar RAWG (${e.message}). Resultados de Wikidata.`,
          noticeIsKey: kind === 'key' || kind === 'network',
        };
      }
    }
    return { games: await this.wikidata.search(query, signal), provider: this.wikidata };
  }

  /** Completa los metadatos del juego elegido; si falla, se queda con lo que ya había. */
  async details(game: CatalogGame, signal?: AbortSignal): Promise<CatalogGame> {
    if (game.source !== 'rawg' || !this.rawg) return game;
    try {
      return await this.rawg.details(game, signal);
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
      return game;
    }
  }
}
