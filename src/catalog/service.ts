import type { CatalogGame } from '../domain/types';
import { IgdbCatalog, IgdbError, type Igdb } from './igdb';
import { CatalogUnavailableError, type CatalogProvider } from './provider';
import { RawgCatalog, RawgError } from './rawg';
import { WikidataCatalog } from './wikidata';

export interface SearchOutcome {
  games: CatalogGame[];
  /** Proveedor que dio los resultados (para la atribución). */
  provider: CatalogProvider;
  /** Aviso si se tuvo que recurrir a una fuente alternativa. */
  notice?: string;
  /** El aviso se resuelve revisando las credenciales en Ajustes. */
  noticeIsKey?: boolean;
}

/**
 * Catálogo de Playtrail, por orden: IGDB (si hay credenciales), RAWG (si hay clave) y Wikidata.
 * Si una fuente falla (credenciales, límite, caída) o no encuentra nada, se pasa a la siguiente.
 */
export class CatalogService {
  readonly igdb: IgdbCatalog | null;
  readonly rawg: RawgCatalog | null;
  readonly wikidata = new WikidataCatalog();

  constructor(rawgKey: string | null, igdb: Igdb | null = null) {
    this.igdb = igdb ? new IgdbCatalog(igdb) : null;
    this.rawg = rawgKey ? new RawgCatalog(rawgKey) : null;
  }

  get primary(): CatalogProvider {
    return this.igdb ?? this.rawg ?? this.wikidata;
  }

  async search(query: string, signal?: AbortSignal): Promise<SearchOutcome> {
    const chain = [this.igdb, this.rawg, this.wikidata].filter((p): p is IgdbCatalog | RawgCatalog | WikidataCatalog => !!p);
    const failures: { name: string; error: CatalogUnavailableError }[] = [];
    let empty: SearchOutcome | null = null;
    for (const [i, p] of chain.entries()) {
      const last = i === chain.length - 1;
      try {
        const games = await p.search(query, signal);
        if (!games.length && !last) {
          empty ??= { games, provider: p };
          continue;
        }
        if (!failures.length) return { games, provider: p };
        const f = failures[0];
        return {
          games,
          provider: p,
          notice: `No se pudo usar ${f.name} (${f.error.message}). Resultados de ${p.attribution.label}.`,
          noticeIsKey: failures.some(({ error: e }) => (e instanceof IgdbError && e.kind === 'credentials') || (e instanceof RawgError && (e.kind === 'key' || e.kind === 'network'))),
        };
      } catch (e) {
        if ((e as Error).name === 'AbortError' || !(e instanceof CatalogUnavailableError) || last) {
          if (last && empty) return empty;
          throw e;
        }
        failures.push({ name: p.attribution.label, error: e });
      }
    }
    return empty ?? { games: [], provider: this.wikidata };
  }

  /** Completa los metadatos del juego elegido; si falla, se queda con lo que ya había. */
  async details(game: CatalogGame, signal?: AbortSignal): Promise<CatalogGame> {
    try {
      if (game.source === 'igdb' && this.igdb) return await this.igdb.details(game, signal);
      if (game.source === 'rawg' && this.rawg) return await this.rawg.details(game, signal);
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e;
    }
    return game;
  }
}
