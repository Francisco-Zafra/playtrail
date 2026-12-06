import type * as React from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { LocalLibraryRepository, LocalSettingsRepository } from './data/localRepository';
import type { CatalogGame, Priority, Rating, Status } from './domain/types';
import { STATUS_META } from './domain/types';
import { useLibrary } from './state/library';
import { usePreferences } from './state/preferences';
import { useServices } from './state/services';
import { AddGameModal } from './ui/components/AddGameModal';
import type { CardActions } from './ui/components/GameCard';
import { GameDetail } from './ui/components/GameDetail';
import { Header } from './ui/components/Header';
import { useRoute } from './ui/router';
import { PALETTES, cssVars } from './ui/theme';
import { DiscoverView } from './ui/views/DiscoverView';
import { LibraryView } from './ui/views/LibraryView';
import { MuralView } from './ui/views/MuralView';
import { SettingsView } from './ui/views/SettingsView';
import { StatsView } from './ui/views/StatsView';
import { routeExternalLinks, storeLoad, storeSave } from './platform';

const store = { load: storeLoad, save: storeSave };
/** Uso de un solo usuario en este equipo. */
const UID = 'local';

function useSystemDark() {
  const mq = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const [dark, setDark] = useState(!!mq?.matches);
  useEffect(() => {
    if (!mq) return;
    const on = () => setDark(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [mq]);
  return dark;
}

function Themed({ dark, palette = 'sobrio', children }: { dark: boolean; palette?: keyof typeof PALETTES; children: React.ReactNode }) {
  const t = dark ? PALETTES[palette].dark : PALETTES[palette].light;
  useEffect(() => {
    document.body.style.background = t.bg;
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  }, [t.bg, dark]);
  return (
    <div className="app" style={cssVars(t) as React.CSSProperties}>
      {children}
    </div>
  );
}

export default function App() {
  const sysDark = useSystemDark();
  const uid = UID;
  const libRepo = useMemo(() => new LocalLibraryRepository(store), []);
  const setRepo = useMemo(() => new LocalSettingsRepository(store), []);
  useEffect(routeExternalLinks, []);
  const services = useServices();
  const { catalog } = services;
  const [prefs, setPrefs] = usePreferences(uid, setRepo);
  const lib = useLibrary(uid, libRepo);
  const route = useRoute();
  const [query, setQuery] = useState('');
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState<{ q: string } | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const detailEntry = detailId ? lib.entries.find((e) => e.gameId === detailId) : undefined;

  const dark = prefs.theme === 'dark' || (prefs.theme === 'system' && sysDark);
  const palette = PALETTES[prefs.palette];
  const tokens = dark ? palette.dark : palette.light;

  const title = (id: string) => lib.entries.find((e) => e.gameId === id)?.game.title ?? '';
  const actions: CardActions = {
    setStatus: (id, s: Status) => lib.update(id, { status: s }, `${title(id)} · ${STATUS_META[s].one}`),
    rate: (id, n: Rating | null, exact?: boolean) => {
      const cur = lib.entries.find((e) => e.gameId === id)?.rating ?? null;
      const r = exact ? n : cur === n ? null : n;
      lib.update(id, { rating: r }, `${title(id)} · ${r ? `${r} de 5` : 'sin valoración'}`);
    },
    setPriority: (id, p: Priority) => {
      const cur = lib.entries.find((e) => e.gameId === id)?.priority ?? null;
      const v = cur === p ? null : p;
      lib.update(id, { priority: v }, `${title(id)} · ${v ? `prioridad ${{ low: 'baja', medium: 'media', high: 'alta' }[v]}` : 'sin prioridad'}`);
    },
    remove: (id) => {
      setMenuFor(null);
      lib.remove(id);
    },
    openDetail: (id) => {
      setMenuFor(null);
      setDetailId(id);
    },
  };

  /**
   * Al añadir un juego que no viene de IGDB (RAWG, Wikidata, manual), si IGDB está configurado se
   * consultan sus tiempos en segundo plano. Los de IGDB ya los traen.
   */
  const addTimes = (entry: { gameId: string; game: CatalogGame }) => {
    const igdb = services.igdb;
    if (!igdb || entry.game.timeToBeat !== undefined) return;
    igdb
      .lookup(entry.game)
      .then((r) => r && lib.enrichGame(entry.gameId, { timeToBeat: r.timeToBeat, externalIds: { igdbGameId: r.igdbGameId } }))
      .catch(() => {});
  };

  const openExisting = useCallback(
    (gameId: string) => {
      setAddOpen(null);
      setQuery('');
      setPrefs({ status: 'all', genre: '', priority: '', rating: '', collapsed: {} });
      if (window.location.hash !== '#/biblioteca') window.location.hash = '#/biblioteca';
      setMenuFor(gameId);
      setFocusId(gameId);
    },
    [setPrefs],
  );

  // Lleva la vista y el foco a un juego concreto (p. ej. al intentar añadir un duplicado).
  useEffect(() => {
    if (!focusId) return;
    const t = window.setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`[data-cover="${CSS.escape(focusId)}"]`);
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el?.focus({ preventScroll: true });
      setFocusId(null);
    }, 60);
    return () => window.clearTimeout(t);
  }, [focusId, route]);

  // Atajos globales: Ctrl+Z deshace; Escape y clic fuera cierran el editor de la carátula.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const typing = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing && !addOpen) {
        e.preventDefault();
        lib.undo();
      }
      if (e.key === 'Escape' && menuFor) {
        const id = menuFor;
        setMenuFor(null);
        document.querySelector<HTMLElement>(`[data-cover="${CSS.escape(id)}"]`)?.focus();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (!menuFor) return;
      const el = e.target as HTMLElement;
      if (el.closest('[data-pop]') || el.closest('[data-cover]') || el.closest('[data-more]')) return;
      setMenuFor(null);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [menuFor, addOpen, lib.undo]);

  return (
    <Themed dark={dark} palette={prefs.palette}>
      <Header
        route={route}
        query={query}
        setQuery={setQuery}
        theme={prefs.theme}
        setTheme={(theme) => setPrefs({ theme })}
        palette={prefs.palette}
        setPalette={(palette) => setPrefs({ palette })}
        dark={dark}
        onAdd={() => setAddOpen({ q: '' })}
      />
      {route === 'biblioteca' && (
        <LibraryView
          entries={lib.entries}
          loading={lib.loading}
          error={lib.error}
          prefs={prefs}
          setPrefs={setPrefs}
          query={query}
          setQuery={setQuery}
          palette={palette}
          tokens={tokens}
          actions={actions}
          menuFor={menuFor}
          setMenuFor={setMenuFor}
          openAdd={(q) => setAddOpen({ q: q ?? '' })}
        />
      )}
      {route === 'estadisticas' && <StatsView entries={lib.entries} tokens={tokens} />}
      {route === 'descubrir' && <DiscoverView />}
      {route === 'mural' && <MuralView entries={lib.entries} palette={palette} services={services} onOpen={setDetailId} onEnrich={lib.enrichGame} />}
      {route === 'ajustes' && <SettingsView repo={libRepo} entries={lib.entries} showToast={lib.showToast} services={services} onEnrich={lib.enrichGame} />}

      {addOpen && (
        <AddGameModal
          initialQuery={addOpen.q}
          catalog={catalog}
          entries={lib.entries}
          palette={palette}
          tokens={tokens}
          onAdd={async (entry) => {
            await lib.add(entry, `${entry.game.title} añadido a ${STATUS_META[entry.status].many}`);
            addTimes(entry);
          }}
          onOpenExisting={openExisting}
          onClose={() => setAddOpen(null)}
        />
      )}

      {detailEntry && (
        <GameDetail
          entry={detailEntry}
          palette={palette}
          services={services}
          onPatchGame={lib.patchGame}
          onEnrich={lib.enrichGame}
          onClose={() => setDetailId(null)}
        />
      )}

      {lib.toast && (
        <div key={lib.toast.id} className={'toast' + (lib.toast.canUndo ? '' : ' noundo')} role="status">
          <span>{lib.toast.text}</span>
          {lib.toast.canUndo && (
            <button type="button" onClick={lib.undo}>
              Deshacer
            </button>
          )}
        </div>
      )}
    </Themed>
  );
}
