import type * as React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { countByStatus, genresOf, matchesFilters, sortEntries } from '../../domain/library';
import type { LibraryEntry, Preferences, Rating, Status } from '../../domain/types';
import { STATUSES, STATUS_META } from '../../domain/types';
import type { Palette, Tokens } from '../theme';
import { GameCard, type CardActions } from '../components/GameCard';
import { Chevron, I, Icon } from '../components/primitives';

interface Props {
  entries: LibraryEntry[];
  loading: boolean;
  error: string | null;
  prefs: Preferences;
  setPrefs(p: Partial<Preferences>): void;
  query: string;
  setQuery(q: string): void;
  palette: Palette;
  tokens: Tokens;
  actions: CardActions;
  menuFor: string | null;
  setMenuFor(id: string | null): void;
  openAdd(q?: string): void;
}

const KEY_STATUS: Record<string, Status> = { j: 'playing', p: 'backlog', c: 'completed', a: 'abandoned' };

export function LibraryView(props: Props) {
  const { entries, loading, error, prefs, setPrefs, query, setQuery, palette, tokens, actions, menuFor, setMenuFor, openAdd } = props;
  const rootRef = useRef<HTMLElement>(null);

  const filters = { query, genre: prefs.genre, priority: prefs.priority, rating: prefs.rating };
  const base = useMemo(() => entries.filter((e) => matchesFilters(e, filters)), [entries, query, prefs.genre, prefs.priority, prefs.rating]);
  const counts = countByStatus(base);
  const list = useMemo(
    () => sortEntries(prefs.status === 'all' ? base : base.filter((e) => e.status === prefs.status), prefs.sort),
    [base, prefs.status, prefs.sort],
  );
  const genres = useMemo(() => genresOf(entries), [entries]);

  // Si una preferencia guardada apunta a un género que ya no existe, no filtrar por él.
  useEffect(() => {
    if (!loading && prefs.genre && !genres.includes(prefs.genre)) setPrefs({ genre: '' });
  }, [loading, prefs.genre, genres, setPrefs]);

  const sectionsStatuses: Status[] = prefs.status === 'all' ? [...STATUSES] : [prefs.status];
  const sections = sectionsStatuses
    .map((s) => ({ s, games: list.filter((e) => e.status === s), open: prefs.status !== 'all' || !prefs.collapsed[s] }))
    .filter((x) => x.games.length > 0);

  const anyFilter = !!(query.trim() || prefs.genre || prefs.priority || prefs.rating);
  const libEmpty = !loading && entries.length === 0;
  const emptyFiltered = !libEmpty && !loading && list.length === 0;
  const clearFilters = () => {
    setQuery('');
    setPrefs({ genre: '', priority: '', rating: '' });
  };

  const moveFocus = (el: HTMLElement, k: string) => {
    const all = Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[data-cover]') ?? []);
    const i = all.indexOf(el);
    if (i < 0) return;
    if (k === 'arrowright' || k === 'arrowleft') return all[i + (k === 'arrowright' ? 1 : -1)]?.focus();
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const down = k === 'arrowdown';
    let best: HTMLElement | null = null;
    let bestTop: number | null = null;
    let bestDx = Infinity;
    for (const x of all) {
      const q = x.getBoundingClientRect();
      const dx = Math.abs(q.left + q.width / 2 - cx);
      if (down ? q.top <= r.top + 4 : q.top >= r.top - 4) continue;
      if (bestTop === null || (down ? q.top < bestTop - 4 : q.top > bestTop + 4)) {
        bestTop = q.top;
        best = x;
        bestDx = dx;
      } else if (Math.abs(q.top - bestTop) <= 4 && dx < bestDx) {
        best = x;
        bestDx = dx;
      }
    }
    best?.focus();
  };

  const onCardKey = (e: React.KeyboardEvent<HTMLButtonElement>, gameId: string) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (KEY_STATUS[k]) {
      e.preventDefault();
      return actions.setStatus(gameId, KEY_STATUS[k]);
    }
    if (/^[0-5]$/.test(k)) {
      e.preventDefault();
      return actions.rate(gameId, (Number(k) || null) as Rating | null, true);
    }
    if (k === 'delete' || k === 'backspace') {
      e.preventDefault();
      return actions.remove(gameId);
    }
    if (k.startsWith('arrow')) {
      e.preventDefault();
      moveFocus(e.currentTarget, k);
    }
  };

  let emptyTitle = '';
  let emptyText = '';
  if (anyFilter) {
    const q = query.trim();
    emptyTitle = q ? `Nada en tu biblioteca coincide con «${q}»` : 'Ningún juego coincide con estos filtros';
    emptyText = q
      ? 'Puede que aún no lo hayas añadido. Puedes buscarlo en el catálogo y registrarlo ahora.'
      : 'Prueba a quitar algún filtro' + (prefs.status !== 'all' ? ' o cambia a Todos.' : '.');
  } else if (prefs.status !== 'all') {
    emptyTitle = `Ningún juego en ${STATUS_META[prefs.status].many}`;
    emptyText = {
      playing: 'Cuando empieces uno, márcalo como Jugando desde su carátula.',
      backlog: 'Añade al backlog lo que quieras jugar más adelante y ordénalo por prioridad.',
      completed: 'Los juegos que termines aparecerán aquí.',
      abandoned: 'Nada abandonado por ahora.',
    }[prefs.status];
  }

  const total = entries.length;

  return (
    <main className="main" ref={rootRef}>
      <div className="titlerow">
        <h1>Biblioteca</h1>
        {!loading && <span className="count">{total === 1 ? '1 juego' : `${total} juegos`}</span>}
      </div>

      {error && (
        <p className="hint error" role="alert" style={{ margin: 0 }}>
          No se pudo cargar la biblioteca: {error}
        </p>
      )}

      {!libEmpty && (
        <div className="toolbar">
          <div className="tabs" role="group" aria-label="Estado">
            {(['all', ...STATUSES] as const).map((id) => (
              <button
                key={id}
                type="button"
                className={'tab' + (prefs.status === id ? ' on' : '')}
                onClick={() => {
                  setPrefs({ status: id });
                  setMenuFor(null);
                }}
                aria-pressed={prefs.status === id}
              >
                {id === 'all' ? 'Todos' : STATUS_META[id].many} <span className="n">{counts[id]}</span>
              </button>
            ))}
          </div>
          <div className="filters">
            <span className="selw">
              <select className={'sel' + (prefs.genre ? ' on' : '')} aria-label="Género" value={prefs.genre} onChange={(e) => setPrefs({ genre: e.target.value })}>
                <option value="">Género</option>
                {genres.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
              <Chevron />
            </span>
            <span className="selw">
              <select
                className={'sel' + (prefs.priority ? ' on' : '')}
                aria-label="Prioridad"
                value={prefs.priority}
                onChange={(e) => setPrefs({ priority: e.target.value as Preferences['priority'] })}
              >
                <option value="">Prioridad</option>
                <option value="high">Prioridad alta</option>
                <option value="medium">Prioridad media</option>
                <option value="low">Prioridad baja</option>
              </select>
              <Chevron />
            </span>
            <span className="selw">
              <select
                className={'sel' + (prefs.rating ? ' on' : '')}
                aria-label="Valoración"
                value={prefs.rating}
                onChange={(e) => setPrefs({ rating: e.target.value as Preferences['rating'] })}
              >
                <option value="">Valoración</option>
                <option value="5">5 estrellas</option>
                <option value="4">4 o más</option>
                <option value="3">3 o más</option>
                <option value="none">Sin valorar</option>
              </select>
              <Chevron />
            </span>
            <span className="vsep" aria-hidden="true" />
            <SortMenu value={prefs.sort === 'hours' ? 'estimated' : prefs.sort} onChange={(sort) => setPrefs({ sort })} backlog={prefs.status === 'backlog'} />
            {anyFilter && (
              <button type="button" className="ghost" onClick={clearFilters} style={{ marginLeft: 8 }}>
                Limpiar
              </button>
            )}
          </div>
        </div>
      )}

      {loading && (
        <div className="grid" aria-busy="true" aria-label="Cargando biblioteca">
          {Array.from({ length: 7 }, (_, i) => (
            <div key={i} className="skeleton" style={{ height: 'auto', aspectRatio: '2/3', opacity: 1 - i * 0.1 }} />
          ))}
        </div>
      )}

      {list.length > 0 && (
        <div className="sections">
          {sections.map(({ s, games, open }) => (
            <section key={s} className="section" aria-label={STATUS_META[s].many}>
              {prefs.status === 'all' && (
                <h2>
                  <button
                    type="button"
                    className="sechead"
                    aria-expanded={open}
                    onClick={() => {
                      setPrefs({ collapsed: { ...prefs.collapsed, [s]: !prefs.collapsed[s] } });
                      setMenuFor(null);
                    }}
                  >
                    <Icon d={I.chevron} size={14} width={2.2} className="chev" style={{ transform: `rotate(${open ? 0 : -90}deg)` }} />
                    <span className="dot" aria-hidden="true" style={{ background: tokens.dots[s] }} />
                    <span>{STATUS_META[s].many}</span>
                    <span className="n">{games.length}</span>
                  </button>
                  <span className="rule" aria-hidden="true" />
                </h2>
              )}
              {open && (
                <div className="grid">
                  {games.map((e, i) => (
                    <GameCard
                      key={e.gameId}
                      entry={e}
                      palette={palette}
                      index={i}
                      menuOpen={menuFor === e.gameId}
                      onToggleMenu={(id) => setMenuFor(menuFor === id ? null : id)}
                      onKey={onCardKey}
                      actions={actions}
                    />
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      )}

      {emptyFiltered && (
        <div className="empty">
          <p className="t">{emptyTitle}</p>
          <p className="d">{emptyText}</p>
          <div className="acts">
            {anyFilter && (
              <button type="button" className="ghost" onClick={clearFilters}>
                Limpiar filtros
              </button>
            )}
            {query.trim() && (
              <button type="button" className="ghost" onClick={() => openAdd(query.trim())}>
                Añadir «{query.trim()}» a la biblioteca
              </button>
            )}
          </div>
        </div>
      )}

      {libEmpty && !error && (
        <div className="libempty">
          <div className="ph" aria-hidden="true">
            <span />
            <span style={{ opacity: 0.7 }} />
            <span style={{ opacity: 0.4 }} />
          </div>
          <p className="t">Tu biblioteca está vacía</p>
          <p className="d">Añade lo que estás jugando, lo que tienes pendiente o lo que ya terminaste. Solo hace falta el título y el estado.</p>
          <div className="btnrow" style={{ marginTop: 10, gap: 20 }}>
            <button type="button" className="primary" onClick={() => openAdd()}>
              <Icon d={I.plus} />
              Añadir el primer juego
            </button>
          </div>
        </div>
      )}

      {list.length > 0 && (
        <p className="shortcuts">
          <span>
            <kbd>←</kbd> <kbd>→</kbd> <kbd>↑</kbd> <kbd>↓</kbd> moverse
          </span>
          <span>
            <kbd>Intro</kbd> editar
          </span>
          <span>
            <kbd>J</kbd> <kbd>P</kbd> <kbd>C</kbd> <kbd>A</kbd> estado
          </span>
          <span>
            <kbd>1</kbd>–<kbd>5</kbd> valorar · <kbd>0</kbd> quitar valoración
          </span>
          <span>
            <kbd>Supr</kbd> quitar
          </span>
          <span>
            <kbd>Ctrl</kbd> <kbd>Z</kbd> deshacer
          </span>
        </p>
      )}
      <SourceCredits entries={entries} />
    </main>
  );
}

const SOURCES = [
  ['igdb', 'IGDB', 'https://www.igdb.com/'],
  ['rawg', 'RAWG', 'https://rawg.io/'],
  ['wikidata', 'Wikidata', 'https://www.wikidata.org/'],
] as const;

/** Atribución de las fuentes de datos que aparecen en la biblioteca. */
function SourceCredits({ entries }: { entries: LibraryEntry[] }) {
  const used = SOURCES.filter(([id]) => entries.some((e) => e.game.source === id));
  if (!used.length) return null;
  return (
    <p className="attrib" style={{ marginTop: 24 }}>
      Datos de juegos de{' '}
      {used.map(([id, label, url], i) => (
        <span key={id}>
          {i > 0 && (i === used.length - 1 ? ' y ' : ', ')}
          <a href={url} target="_blank" rel="noreferrer">
            {label}
          </a>
        </span>
      ))}
      .
    </p>
  );
}

const SORTS: [Preferences['sort'], string][] = [
  ['recent', 'Añadidos recientemente'],
  ['title', 'Título'],
  ['rating', 'Valoración'],
  ['shortest', 'Duración: más cortos'],
  ['estimated', 'Duración: más largos'],
];

/**
 * Selector de orden. Es un menú propio y no un <select>: la lista nativa de Windows se abre desde
 * el borde izquierdo y, pegada al lado derecho de la ventana, se salía de ella. Este se alinea a la
 * derecha. Teclas ↑ ↓ para moverse y Escape para cerrar.
 */
function SortMenu({ value, onChange, backlog }: { value: Preferences['sort']; onChange: (v: Preferences['sort']) => void; backlog: boolean }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  // En el Backlog se ordena por la nota de IGDB (aún no hay valoración propia).
  const sorts = SORTS.map(([k, t]) => [k, backlog && k === 'rating' ? 'Valoración de IGDB' : t] as [Preferences['sort'], string]);
  const label = sorts.find(([k]) => k === value)?.[1] ?? sorts[0][1];

  useEffect(() => {
    if (!open) return;
    wrap.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    const down = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', down);
    return () => document.removeEventListener('mousedown', down);
  }, [open]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      btn.current?.focus();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...(wrap.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  };

  return (
    <div className="sortwrap" ref={wrap} onKeyDown={onKey}>
      <button ref={btn} type="button" className="sel strong sortbtn" aria-haspopup="menu" aria-expanded={open} aria-label={`Ordenar por: ${label}`} onClick={() => setOpen((v) => !v)}>
        {label}
        <Chevron />
      </button>
      {open && (
        <div className="pop menu sortmenu" role="menu" aria-label="Ordenar por">
          <div className="menu-label">Ordenar por</div>
          {sorts.map(([k, text]) => (
            <button
              key={k}
              type="button"
              className="row"
              role="menuitemradio"
              aria-checked={value === k}
              onClick={() => {
                onChange(k);
                setOpen(false);
                btn.current?.focus();
              }}
            >
              <span className="grow">{text}</span>
              {value === k && <Icon d={I.check} size={15} width={2.2} style={{ color: 'var(--accentink)' }} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
