import type * as React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CatalogProvider } from '../../catalog/provider';
import type { CatalogService } from '../../catalog/service';
import { makeManualGame } from '../../catalog/manual';
import { findDuplicate, parseHours, releaseYear } from '../../domain/library';
import type { CatalogGame, LibraryEntry, Priority, Rating, Status } from '../../domain/types';
import { ADD_STATUS_ORDER, PRIORITY_LABEL, STATUS_META } from '../../domain/types';
import type { Palette, Tokens } from '../theme';
import { CoverArt, I, Icon, Stars, coverBg } from './primitives';

interface Props {
  initialQuery: string;
  catalog: CatalogService;
  entries: LibraryEntry[];
  palette: Palette;
  tokens: Tokens;
  onAdd(entry: Omit<LibraryEntry, 'createdAt' | 'updatedAt'>): Promise<void>;
  onOpenExisting(gameId: string): void;
  onClose(): void;
}

type Search = { state: 'idle' } | { state: 'loading' } | { state: 'error'; message: string } | { state: 'done'; results: CatalogGame[]; provider: CatalogProvider; notice?: string; noticeIsKey?: boolean };

function subtitle(g: CatalogGame) {
  const parts = [releaseYear(g), g.genres.slice(0, 2).join(', '), g.platforms.slice(0, 3).join(', ')].filter(Boolean);
  return parts.join(' · ') || (g.source === 'manual' ? 'Alta manual' : 'Sin más datos en el catálogo');
}

export function AddGameModal({ initialQuery, catalog, entries, palette, tokens, onAdd, onOpenExisting, onClose }: Props) {
  const [query, setQuery] = useState(initialQuery);
  const [search, setSearch] = useState<Search>({ state: 'idle' });
  const [hi, setHi] = useState(0);
  const [sel, setSel] = useState<CatalogGame | null>(null);
  const [status, setStatus] = useState<Status>('backlog');
  const [prio, setPrio] = useState<Priority | null>('medium');
  const [forTwo, setForTwo] = useState(false);
  const [rating, setRating] = useState<Rating | null>(null);
  const [manual, setManual] = useState<{ title: string; year: string; genres: string; est: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [enriching, setEnriching] = useState(false);
  const enrichRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => inputRef.current?.focus(), []);

  // Búsqueda con espera breve tras dejar de escribir; cancela peticiones obsoletas.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || manual) {
      setSearch({ state: 'idle' });
      return;
    }
    const ctrl = new AbortController();
    setSearch({ state: 'loading' });
    const t = window.setTimeout(() => {
      catalog
        .search(q, ctrl.signal)
        .then((out) => {
          setSearch({ state: 'done', results: out.games, provider: out.provider, notice: out.notice, noticeIsKey: out.noticeIsKey });
          setHi(0);
        })
        .catch((e: Error) => {
          if (e.name !== 'AbortError') setSearch({ state: 'error', message: e.message });
        });
    }, 400);
    return () => {
      ctrl.abort();
      window.clearTimeout(t);
    };
  }, [query, catalog, manual, retry]);

  useEffect(() => () => enrichRef.current?.abort(), []);

  const results = search.state === 'done' ? search.results : [];
  const owned = useMemo(() => results.map((g) => findDuplicate(entries, g)), [results, entries]);

  const select = (g: CatalogGame, i: number) => {
    const dup = findDuplicate(entries, g);
    if (dup) return onOpenExisting(dup.gameId);
    setSel(g);
    setHi(i);
    // Completa la ficha solo para el juego elegido (RAWG: descripción, desarrolladores, AppID de Steam; IGDB: tiempos).
    enrichRef.current?.abort();
    if (g.source === 'rawg' || g.source === 'igdb') {
      const ctrl = new AbortController();
      enrichRef.current = ctrl;
      setEnriching(true);
      catalog
        .details(g, ctrl.signal)
        .then((full) => {
          if (ctrl.signal.aborted) return;
          setSel((cur) => (cur && cur.id === g.id ? full : cur));
          setEnriching(false);
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setEnriching(false);
        });
    } else setEnriching(false);
    setStatus('backlog');
    setPrio('medium');
    setForTwo(false);
    setRating(null);
    setSaveError(null);
  };

  const startManual = () => {
    setManual({ title: query.trim(), year: '', genres: '', est: '' });
    setSel(null);
  };

  const manualDup = useMemo(() => {
    if (!manual || !manual.title.trim()) return undefined;
    return findDuplicate(entries, makeManualGame({ title: manual.title }));
  }, [manual, entries]);

  const confirmManual = () => {
    if (!manual || !manual.title.trim() || manualDup) return;
    const est = parseHours(manual.est);
    if (est === 'invalid') return setSaveError('La duración estimada debe ser un número de horas.');
    setSel(
      makeManualGame({
        title: manual.title,
        year: manual.year.trim(),
        genres: manual.genres.split(',').map((s) => s.trim()).filter(Boolean),
        estimatedHours: est,
      }),
    );
    setManual(null);
    setSaveError(null);
  };

  const confirm = async () => {
    if (!sel || saving || enriching) return;
    const dup = findDuplicate(entries, sel);
    if (dup) return onOpenExisting(dup.gameId);
    setSaving(true);
    setSaveError(null);
    try {
      await onAdd({
        gameId: sel.id,
        status,
        rating: status === 'backlog' ? null : rating,
        hoursPlayed: null,
        priority: status === 'backlog' ? prio : null,
        ...(status === 'backlog' && forTwo ? { forTwo } : {}),
        game: sel,
      });
      onClose();
    } catch (e) {
      setSaveError((e as Error).message || 'No se pudo guardar.');
      setSaving(false);
    }
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (sel) setSel(null);
      else if (manual) setManual(null);
      else onClose();
      return;
    }
    const tag = (e.target as HTMLElement).tagName;
    if (sel && e.key === 'Enter' && tag !== 'BUTTON') {
      e.preventDefault();
      void confirm();
    }
  };

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (sel) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!results.length) return;
      const d = e.key === 'ArrowDown' ? 1 : -1;
      setHi((h) => (h + d + results.length) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const g = results[hi];
      if (g) select(g, hi);
    }
  };

  const hasQ = query.trim().length > 0;

  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="add-title" onKeyDown={onKey}>
        <div className="modalhead">
          <h2 id="add-title">Añadir un juego</h2>
          <button type="button" className="iconbtn" aria-label="Cerrar" onClick={onClose}>
            <Icon d={I.close} />
          </button>
        </div>
        <div className="modalbody">
          {!manual && (
            <div className="stack">
              <label htmlFor="add-q" className="flabel">
                Buscar en el catálogo
              </label>
              <div className="bigsearch">
                <Icon d={I.search} size={17} />
                <input
                  id="add-q"
                  ref={inputRef}
                  className="search"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setSel(null);
                  }}
                  onKeyDown={onSearchKey}
                  placeholder="Título del juego"
                  autoComplete="off"
                  role="combobox"
                  aria-expanded={results.length > 0 && !sel}
                  aria-controls="add-results"
                  aria-activedescendant={results.length && !sel ? `add-r-${hi}` : undefined}
                />
                {query && (
                  <button
                    type="button"
                    className="iconbtn clearbtn"
                    aria-label="Borrar búsqueda"
                    onClick={() => {
                      setQuery('');
                      setSel(null);
                      inputRef.current?.focus();
                    }}
                  >
                    <Icon d={I.close} size={14} />
                  </button>
                )}
              </div>
            </div>
          )}

          {!sel && !manual && (
            <>
              {search.state === 'loading' && (
                <div className="stack" aria-live="polite" aria-busy="true">
                  <span className="sr">Buscando…</span>
                  <div className="skeleton" />
                  <div className="skeleton" style={{ opacity: 0.7 }} />
                  <div className="skeleton" style={{ opacity: 0.4 }} />
                </div>
              )}
              {search.state === 'done' && results.length > 0 && (
                <div id="add-results" role="listbox" aria-label="Resultados" className="results">
                  {results.map((g, i) => {
                    const dup = owned[i];
                    return (
                      <button
                        key={g.id}
                        id={`add-r-${i}`}
                        type="button"
                        className={'pick' + (i === hi ? ' hi' : '')}
                        role="option"
                        aria-selected={i === hi}
                        onClick={() => select(g, i)}
                      >
                        <span className="cover" aria-hidden="true" style={{ background: coverBg(g, palette) }}>
                          <CoverArt game={g} palette={palette} showTitle={false} />
                        </span>
                        <span className="txt">
                          <span className="t">{g.title}</span>
                          <span className="s">{subtitle(g)}</span>
                        </span>
                        {dup && <span className="owned">En tu biblioteca · {STATUS_META[dup.status].one}</span>}
                      </button>
                    );
                  })}
                </div>
              )}
              {search.state === 'idle' && !hasQ && (
                <p className="hint">
                  Los resultados aparecen mientras escribes. <kbd>↑</kbd> <kbd>↓</kbd> para moverte e <kbd>Intro</kbd> para elegir.
                </p>
              )}
              {search.state === 'done' && results.length === 0 && <p className="hint">Ningún juego del catálogo coincide con «{query.trim()}».</p>}
              {search.state === 'error' && (
                <p className="hint error" role="alert">
                  No se pudo consultar el catálogo ({search.message}).{' '}
                  <button type="button" className="ghost" onClick={() => setRetry((r) => r + 1)}>
                    Reintentar
                  </button>
                </p>
              )}
              {(search.state === 'done' || search.state === 'error') && (
                <p className="hint">
                  ¿No aparece?{' '}
                  <button type="button" className="ghost" onClick={startManual}>
                    Añadirlo manualmente
                  </button>
                </p>
              )}
              {search.state === 'done' && search.notice && (
                <p className="hint" role="status">
                  {search.notice}
                  {search.noticeIsKey && (
                    <>
                      {' '}
                      <a href="#/ajustes" onClick={onClose}>
                        Revisar la clave en Ajustes
                      </a>
                    </>
                  )}
                </p>
              )}
              {search.state === 'done' && <Attribution provider={search.provider} />}
            </>
          )}

          {manual && (
            <div className="stack" style={{ gap: 14 }}>
              <div className="stack">
                <label htmlFor="m-title" className="flabel">
                  Título
                </label>
                <input id="m-title" className="field" autoFocus value={manual.title} onChange={(e) => setManual({ ...manual, title: e.target.value })} maxLength={300} />
              </div>
              <div className="manualgrid">
                <div className="stack">
                  <label htmlFor="m-genres" className="flabel">
                    Géneros <span className="opt-note">· opcional, separados por comas</span>
                  </label>
                  <input id="m-genres" className="field" value={manual.genres} onChange={(e) => setManual({ ...manual, genres: e.target.value })} />
                </div>
                <div className="stack">
                  <label htmlFor="m-year" className="flabel">
                    Año
                  </label>
                  <input id="m-year" className="field" inputMode="numeric" maxLength={4} value={manual.year} onChange={(e) => setManual({ ...manual, year: e.target.value })} />
                </div>
              </div>
              <div className="stack">
                <label htmlFor="m-est" className="flabel">
                  Duración estimada <span className="opt-note">· opcional, en horas; no son horas jugadas</span>
                </label>
                <input id="m-est" className="field" inputMode="decimal" style={{ maxWidth: 140 }} value={manual.est} onChange={(e) => setManual({ ...manual, est: e.target.value })} />
              </div>
              {manualDup && (
                <p className="hint" role="status">
                  Ya tienes «{manualDup.game.title}» como {STATUS_META[manualDup.status].one}.{' '}
                  <button type="button" className="ghost" onClick={() => onOpenExisting(manualDup.gameId)}>
                    Editarlo
                  </button>
                </p>
              )}
              <div className="btnrow">
                <button type="button" className="primary" disabled={!manual.title.trim() || !!manualDup} onClick={confirmManual}>
                  Continuar
                </button>
                <button type="button" className="ghost" onClick={() => setManual(null)}>
                  Volver al catálogo
                </button>
              </div>
            </div>
          )}

          {sel && (
            <>
              <div className="selected">
                <span className="cover" aria-hidden="true" style={{ background: coverBg(sel, palette) }}>
                  <CoverArt game={sel} palette={palette} />
                </span>
                <div className="info">
                  <span className="name">{sel.title}</span>
                  <span className="meta">{subtitle(sel)}</span>
                  {enriching ? (
                    <span className="meta" aria-live="polite">
                      Cargando la ficha…
                    </span>
                  ) : (
                    sel.developers.length > 0 && <span className="meta">{sel.developers.slice(0, 2).join(', ')}</span>
                  )}
                  <button type="button" className="ghost" onClick={() => setSel(null)} style={{ alignSelf: 'flex-start', marginTop: 6 }}>
                    Cambiar de juego
                  </button>
                </div>
              </div>
              <div className="stack">
                <span className="flabel" id="add-status-l">
                  Añadir como
                </span>
                <div role="radiogroup" aria-labelledby="add-status-l" className="opts4">
                  {ADD_STATUS_ORDER.map((s) => (
                    <button key={s} type="button" className={'opt solid' + (status === s ? ' on' : '')} role="radio" aria-checked={status === s} onClick={() => setStatus(s)}>
                      {STATUS_META[s].one}
                    </button>
                  ))}
                </div>
              </div>
              {status === 'backlog' && (
                <div className="stack">
                  <div className="priohead">
                    <span className="flabel" id="add-prio-l">
                      Prioridad <span className="opt-note">· ¿cuándo quieres jugarlo?</span>
                    </span>
                    <button type="button" className={'twotoggle' + (forTwo ? ' on' : '')} aria-pressed={forTwo} title="Para jugarlo entre dos: irá aparte en el Backlog" onClick={() => setForTwo(!forTwo)}>
                      <Icon d={forTwo ? I.check : I.two} size={14} width={1.9} />
                      Para dos
                    </button>
                  </div>
                  <div role="radiogroup" aria-labelledby="add-prio-l" className="opts3">
                    {(
                      [
                        ['high', tokens.danger],
                        ['medium', tokens.dots.playing],
                        ['low', tokens.muted],
                      ] as [Priority, string][]
                    ).map(([p, dot]) => (
                      <button key={p} type="button" className={'opt soft' + (prio === p ? ' on' : '')} role="radio" aria-checked={prio === p} onClick={() => setPrio(prio === p ? null : p)}>
                        <span className="dot" aria-hidden="true" style={{ background: dot }} />
                        {PRIORITY_LABEL[p]}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {status !== 'backlog' && (
                <div className="raterow">
                  <span className="flabel" id="add-rate-l">
                    Valoración <span className="opt-note">· opcional</span>
                  </span>
                  <Stars value={rating} onSet={(n) => setRating(rating === n ? null : n)} size={22} large labelledBy="add-rate-l" />
                </div>
              )}
              {saveError && (
                <p className="hint error" role="alert">
                  {saveError}
                </p>
              )}
            </>
          )}
          {!sel && manual && saveError && (
            <p className="hint error" role="alert">
              {saveError}
            </p>
          )}
        </div>
        {sel && (
          <div className="modalfoot">
            <button type="button" className="primary lg" onClick={() => void confirm()} disabled={saving || enriching}>
              {saving ? 'Guardando…' : enriching ? 'Cargando la ficha…' : `Añadir a ${STATUS_META[status].many}`}
            </button>
            <button type="button" className="secondary" onClick={onClose}>
              Cancelar
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** Atribución obligatoria de la fuente de los datos. */
export function Attribution({ provider }: { provider: CatalogProvider }) {
  return (
    <p className="attrib">
      Datos de{' '}
      <a href={provider.attribution.url} target="_blank" rel="noreferrer">
        {provider.attribution.label}
      </a>
      {provider.id === 'wikidata' ? ' (CC0)' : ''}{provider.id === 'igdb' ? '' : ' · carátulas de Steam cuando existen'}.
    </p>
  );
}
