import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchCandidates, type IgdbQuery } from '../catalog/discovery';
import {
  EMPTY_DISCOVERY,
  parseDiscovery,
  serializeDiscovery,
  yearKey,
  type DiscoveryAction,
  type DiscoveryData,
  type HistoryItem,
} from '../data/discoveryFile';
import type { TextStore } from '../data/localRepository';
import type { Candidate, Filters } from '../domain/recommend';
import type { SteamReviews } from '../domain/steam';
import type { CatalogGame, LibraryEntry } from '../domain/types';

/** Las reseñas de Steam se reutilizan al renovar la tanda durante este tiempo; «sin datos» se vuelve a mirar. */
const STEAM_TTL_MS = 30 * 86_400_000;
const freshSteam = (s: SteamReviews | null | undefined) => (s && Date.now() - Date.parse(s.fetchedAt) < STEAM_TTL_MS ? s : undefined);

/** La tanda de candidatos se renueva sola pasado este tiempo. */
const POOL_TTL_MS = 3 * 86_400_000;

/**
 * Estado de Descubrir: historial, filtros y candidatos de IGDB, guardados en discovery.json.
 * La cola en sí (orden y motivos) se calcula en la vista a partir de esto y de la biblioteca.
 */
export function useDiscovery(store: TextStore, igdb: IgdbQuery | null, entries: LibraryEntry[], libraryReady: boolean) {
  const [data, setData] = useState<DiscoveryData>(EMPTY_DISCOVERY);
  const [loaded, setLoaded] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dataRef = useRef(data);
  dataRef.current = data;
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const writing = useRef<Promise<void>>(Promise.resolve());
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    store
      .load('discovery')
      .then((t) => setData(parseDiscovery(t)))
      .catch(() => setData(EMPTY_DISCOVERY))
      .finally(() => setLoaded(true));
  }, [store]);

  /** Cambia el estado y lo guarda (las escrituras van en orden). */
  const commit = useCallback(
    (fn: (d: DiscoveryData) => DiscoveryData) => {
      const next = fn(dataRef.current);
      dataRef.current = next;
      setData(next);
      const text = serializeDiscovery(next);
      writing.current = writing.current.catch(() => {}).then(() => store.save('discovery', text));
      writing.current.catch((e: unknown) => setError(`No se pudo guardar el historial: ${(e as Error).message ?? e}`));
    },
    [store],
  );

  /** Busca candidatos en IGDB. more = siguiente página de las búsquedas por género, sin borrar la tanda actual. */
  const refresh = useCallback(
    async (more = false) => {
      if (!igdb) return;
      abort.current?.abort();
      const ac = new AbortController();
      abort.current = ac;
      setFetching(true);
      setError(null);
      const d = dataRef.current;
      const page = more && d.pool ? d.pool.page + 1 : 0;
      const skip = new Set<number>();
      for (const e of entriesRef.current) if (e.game.externalIds.igdbGameId) skip.add(Number(e.game.externalIds.igdbGameId));
      for (const [id, h] of Object.entries(d.history)) if (h.action === 'dismissed' && id.startsWith('igdb-')) skip.add(Number(id.slice(5)));
      try {
        const found = await fetchCandidates(igdb, entriesRef.current, { filters: d.filters, skipIgdbIds: skip, page, signal: ac.signal });
        if (ac.signal.aborted) return;
        commit((cur) => {
          const merged = new Map<string, Candidate>();
          const before = new Map((cur.pool?.candidates ?? []).map((c) => [c.game.id, c]));
          if (more) for (const c of before.values()) merged.set(c.game.id, c);
          for (const c of found) {
            const prev = merged.get(c.game.id) ?? before.get(c.game.id);
            merged.set(
              c.game.id,
              prev
                ? { ...c, similarTo: [...new Set([...prev.similarTo, ...c.similarTo])], game: { ...c.game, timeToBeat: prev.game.timeToBeat }, steam: freshSteam(prev.steam) }
                : c,
            );
          }
          return { ...cur, pool: { fetchedAt: Date.now(), page, yearKey: yearKey(cur.filters), candidates: [...merged.values()] } };
        });
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
        setError((e as Error).message || 'No se pudo consultar IGDB.');
      } finally {
        if (abort.current === ac) {
          abort.current = null;
          setFetching(false);
        }
      }
    },
    [igdb, commit],
  );

  // Primera búsqueda, renovación periódica y nueva búsqueda si cambian los años.
  const yk = yearKey(data.filters);
  useEffect(() => {
    if (!loaded || !libraryReady || !igdb) return;
    const p = dataRef.current.pool;
    if (p && p.yearKey === yk && Date.now() - p.fetchedAt < POOL_TTL_MS) return;
    const t = window.setTimeout(() => void refresh(), p && p.yearKey !== yk ? 700 : 0);
    return () => window.clearTimeout(t);
  }, [loaded, libraryReady, igdb, yk, refresh]);

  useEffect(() => () => abort.current?.abort(), []);

  const record = useCallback(
    (game: CatalogGame, action: DiscoveryAction) => {
      const item: HistoryItem = { action, at: Date.now(), title: game.title, ...(action === 'dismissed' ? { game } : {}) };
      commit((d) => ({ ...d, history: { ...d.history, [game.id]: item } }));
    },
    [commit],
  );

  /** Deja el historial de un juego como estaba (null = sin registro): deshacer o recuperar. */
  const restore = useCallback(
    (gameId: string, item: HistoryItem | null = null) =>
      commit((d) => {
        const history = { ...d.history };
        if (item) history[gameId] = item;
        else delete history[gameId];
        return { ...d, history };
      }),
    [commit],
  );

  const setFilters = useCallback((patch: Partial<Filters>) => commit((d) => ({ ...d, filters: { ...d.filters, ...patch } })), [commit]);

  /** Completa la ficha de un candidato (p. ej. con sus tiempos) sin volver a buscar. */
  const patchCandidate = useCallback(
    (gameId: string, patch: Partial<CatalogGame>) =>
      commit((d) =>
        d.pool ? { ...d, pool: { ...d.pool, candidates: d.pool.candidates.map((c) => (c.game.id === gameId ? { ...c, game: { ...c.game, ...patch } } : c)) } } : d,
      ),
    [commit],
  );

  /** Guarda las reseñas de Steam de un candidato (null = sin datos). */
  const setSteam = useCallback(
    (gameId: string, steam: SteamReviews | null) =>
      commit((d) => (d.pool ? { ...d, pool: { ...d.pool, candidates: d.pool.candidates.map((c) => (c.game.id === gameId ? { ...c, steam } : c)) } } : d)),
    [commit],
  );

  return { ...data, loaded, fetching, error, refresh, record, restore, setFilters, patchCandidate, setSteam };
}
