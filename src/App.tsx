import type * as React from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { CatalogService } from './catalog/service';
import { getDb } from './data/firebase';
import { FirestoreLibraryRepository, FirestoreSettingsRepository } from './data/firestoreRepository';
import type { Priority, Rating, Status } from './domain/types';
import { STATUS_META } from './domain/types';
import { signOutUser, useAuth } from './state/auth';
import { useLibrary } from './state/library';
import { usePreferences } from './state/preferences';
import { useRawgKey } from './state/rawgKey';
import { AddGameModal } from './ui/components/AddGameModal';
import type { CardActions } from './ui/components/GameCard';
import { Header } from './ui/components/Header';
import { useRoute } from './ui/router';
import { PALETTES, cssVars } from './ui/theme';
import { DiscoverView } from './ui/views/DiscoverView';
import { LibraryView } from './ui/views/LibraryView';
import { LoginView } from './ui/views/LoginView';
import { MuralView } from './ui/views/MuralView';
import { SettingsView } from './ui/views/SettingsView';
import { StatsView } from './ui/views/StatsView';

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

/** Antes de iniciar sesión se usa el tema del sistema con la paleta Sobria. */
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
  const auth = useAuth();
  const sysDark = useSystemDark();
  if (auth.status === 'loading') return <Themed dark={sysDark}>{null}</Themed>;
  if (auth.status === 'signedOut')
    return (
      <Themed dark={sysDark}>
        <LoginView />
      </Themed>
    );
  return <Shell key={auth.user.uid} user={auth.user} sysDark={sysDark} />;
}

function Shell({ user, sysDark }: { user: User; sysDark: boolean }) {
  const uid = user.uid;
  const libRepo = useMemo(() => new FirestoreLibraryRepository(getDb()), []);
  const setRepo = useMemo(() => new FirestoreSettingsRepository(getDb()), []);
  const rawgKey = useRawgKey();
  const catalog = useMemo(() => new CatalogService(rawgKey), [rawgKey]);
  const [prefs, setPrefs] = usePreferences(uid, setRepo);
  const lib = useLibrary(uid, libRepo);
  const route = useRoute();
  const [query, setQuery] = useState('');
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState<{ q: string } | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);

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
        user={user}
        query={query}
        setQuery={setQuery}
        theme={prefs.theme}
        setTheme={(theme) => setPrefs({ theme })}
        palette={prefs.palette}
        setPalette={(palette) => setPrefs({ palette })}
        dark={dark}
        onAdd={() => setAddOpen({ q: '' })}
        onSignOut={() => void signOutUser()}
        onExport={() => {
          // TEMPORAL: migración a la app de escritorio.
          const data = {
            format: 'playtrail-library',
            version: 1,
            exportedAt: new Date().toISOString(),
            entries: lib.entries.map((e) => ({ ...e, createdAt: new Date(e.createdAt).toISOString(), updatedAt: new Date(e.updatedAt).toISOString() })),
          };
          const a = document.createElement('a');
          a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
          a.download = `playtrail-${new Date().toISOString().slice(0, 10)}.json`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        }}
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
      {route === 'mural' && <MuralView entries={lib.entries} palette={palette} />}
      {route === 'ajustes' && <SettingsView />}

      {addOpen && (
        <AddGameModal
          initialQuery={addOpen.q}
          catalog={catalog}
          entries={lib.entries}
          palette={palette}
          tokens={tokens}
          onAdd={(entry) => lib.add(entry, `${entry.game.title} añadido a ${STATUS_META[entry.status].many}`)}
          onOpenExisting={openExisting}
          onClose={() => setAddOpen(null)}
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
