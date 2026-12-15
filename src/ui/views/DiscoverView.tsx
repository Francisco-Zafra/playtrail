import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { igdbGameUrl, steamStoreUrl } from '../../catalog/links';
import { loadGameMedia, type GameMedia } from '../../catalog/media';
import { fetchSteamReviews } from '../../catalog/steamReviews';
import { excludedIds, type DiscoveryAction } from '../../data/discoveryFile';
import type { TextStore } from '../../data/localRepository';
import { durationHours, genresOf, releaseYear } from '../../domain/library';
import {
  DEFAULT_FILTERS,
  igdbMinFor,
  libraryProfile,
  needsSteam,
  rankBacklog,
  rankCandidates,
  seedEntries,
  type Reason,
  type Recommendation,
} from '../../domain/recommend';
import { placeName } from '../../domain/releases';
import { positivePct, steamLabel } from '../../domain/steam';
import type { LibraryEntry, Rating, Status } from '../../domain/types';
import { STATUS_META } from '../../domain/types';
import { useDiscovery } from '../../state/discovery';
import type { Services } from '../../state/services';
import { fmtDuration } from '../components/GameCard';
import { MediaGallery } from '../components/MediaGallery';
import { SteamStoreView } from './SteamStoreView';
import { CoverArt, coverBg, I, Icon, Stars } from '../components/primitives';
import type { Palette } from '../theme';

type NewEntry = Omit<LibraryEntry, 'createdAt' | 'updatedAt'>;

interface Props {
  store: TextStore;
  entries: LibraryEntry[];
  libraryReady: boolean;
  palette: Palette;
  services: Services;
  /** Alta en la biblioteca (con aviso y deshacer). */
  onAdd: (entry: NewEntry, text: string) => Promise<void>;
  onStart: (gameId: string) => void;
  onOpen: (gameId: string) => void;
  /** Aviso con «Deshacer» que ejecuta onUndo. */
  showToast: (text: string, onUndo: () => void) => void;
}

type Tab = 'nuevos' | 'ahora' | 'tienda';

function ReasonText({ r }: { r: Reason }) {
  return (
    <>
      {r.parts.map((p, i) => (i % 2 ? <strong key={i}>{p}</strong> : <span key={i}>{p}</span>))}
    </>
  );
}

const MIN_REVIEWS = [0, 100, 500, 2000, 10000];
const thisYear = new Date().getFullYear();
const PRESETS: { label: string; from: number | null; to: number | null }[] = [
  { label: 'Cualquier año', from: null, to: null },
  { label: 'Últimos 3 años', from: thisYear - 2, to: null },
  { label: '2010 en adelante', from: 2010, to: null },
  { label: 'Clásicos (antes de 2010)', from: null, to: 2009 },
];
const FILTER_ICON = 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5a2 2 0 1 0 0 4a2 2 0 1 0 0-4zM10 15a2 2 0 1 0 0 4a2 2 0 1 0 0-4z';

/**
 * Descubrir (diseño «Descubrir» del canvas): la ventana entera sin desplazarse, en tres columnas
 * (carátula y datos · tráileres y capturas · ficha y acciones), y «Qué juego ahora» para el backlog.
 * Atajos: B guardar, N no me interesa, → saltar; «,» y «.» recorren la galería.
 */
export function DiscoverView({ store, entries, libraryReady, palette, services, onAdd, onStart, onOpen, showToast }: Props) {
  const igdb = services.igdb;
  const d = useDiscovery(store, igdb, entries, libraryReady);
  const [tab, setTab] = useState<Tab>('nuevos');
  const [showFilters, setShowFilters] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  /** Juegos resueltos en esta visita (para «n de N»). */
  const [done, setDone] = useState(0);
  const filtersRef = useRef<HTMLDivElement>(null);
  // Alto disponible bajo la cabecera de la app (que puede ocupar dos líneas si la ventana es estrecha).
  const mainRef = useRef<HTMLElement>(null);
  const [top, setTop] = useState(64);
  useLayoutEffect(() => {
    const measure = () => mainRef.current && setTop(Math.round(mainRef.current.getBoundingClientRect().top + window.scrollY));
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const dismissedGames = useMemo(
    () => Object.values(d.history).flatMap((h) => (h.action === 'dismissed' && h.game ? [h.game] : [])),
    [d.history],
  );
  const queue = useMemo<Recommendation[]>(() => {
    if (!d.pool) return [];
    return rankCandidates(d.pool.candidates, entries, {
      profile: libraryProfile(entries, dismissedGames),
      filters: d.filters,
      exclude: excludedIds(d.history),
    });
  }, [d.pool, entries, dismissedGames, d.filters, d.history]);
  const backlog = useMemo(() => rankBacklog(entries), [entries]);
  const solo = backlog.filter((p) => !p.entry.forTwo);
  const duo = backlog.filter((p) => p.entry.forTwo);
  const hasSeeds = useMemo(() => seedEntries(entries).length > 0, [entries]);

  // La recomendación visible queda fijada: la cola se reordena al llegar reseñas de Steam o
  // tiempos, y sin esto otro juego podría adelantarla y sustituirla sin que hayas hecho nada.
  // Solo cambia al actuar sobre ella o si deja de cumplir los filtros.
  const [pinned, setPinned] = useState<string | null>(null);
  const pinnedRec = pinned ? queue.find((r) => r.candidate.game.id === pinned) : undefined;
  // Si la primera aún no tiene reseñas de Steam, se espera a tenerlas (puede no pasar el mínimo).
  const head = queue[0] ?? null;
  const checking = !pinnedRec && !!head && needsSteam(head.candidate);
  const current = pinnedRec ?? (checking ? null : head);
  const currentId = current?.candidate.game.id ?? null;
  useEffect(() => {
    if (currentId !== pinned) setPinned(currentId);
  }, [currentId, pinned]);

  // Tráileres y capturas de la visible; la siguiente se prepara de antemano.
  const [media, setMedia] = useState<{ id: string; media: GameMedia } | null>(null);
  const nextGame = queue.find((r) => r.candidate.game.id !== currentId)?.candidate.game;
  useEffect(() => {
    if (!current) return;
    const g = current.candidate.game;
    let alive = true;
    loadGameMedia(g, igdb)
      .then((m) => alive && setMedia({ id: g.id, media: m }))
      .catch(() => alive && setMedia({ id: g.id, media: { items: [], source: null } }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentId, igdb]);
  useEffect(() => {
    if (nextGame) void loadGameMedia(nextGame, igdb).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextGame?.id, igdb]);

  // Reseñas de Steam de las primeras de la cola, de una en una (cada resultado reordena la cola).
  const nextSteam = queue.slice(0, 6).find((r) => needsSteam(r.candidate))?.candidate;
  const nextSteamId = nextSteam?.game.id;
  const nextSteamApp = nextSteam?.game.externalIds.steamAppId;
  useEffect(() => {
    if (!nextSteamId || !nextSteamApp) return;
    const ac = new AbortController();
    fetchSteamReviews(nextSteamApp, ac.signal)
      .then((r) => d.setSteam(nextSteamId, r))
      .catch(() => !ac.signal.aborted && d.setSteam(nextSteamId, null));
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextSteamId, nextSteamApp]);

  // Tiempos de IGDB de la visible (una consulta, solo si aún no se tienen).
  const curIgdb = current?.candidate.game.externalIds.igdbGameId;
  const curHasTimes = current?.candidate.game.timeToBeat !== undefined;
  useEffect(() => {
    if (!igdb || !currentId || !curIgdb || curHasTimes) return;
    const ac = new AbortController();
    igdb
      .timeToBeat(Number(curIgdb), ac.signal)
      .then((t) => d.patchCandidate(currentId, { timeToBeat: t }))
      .catch(() => {});
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [igdb, currentId, curIgdb, curHasTimes]);

  const act = async (rec: Recommendation, action: DiscoveryAction, played?: { status: Status; rating: Rating | null }) => {
    const g = rec.candidate.game;
    const prev = d.history[g.id] ?? null;
    if (action === 'saved' || action === 'played') {
      const status = played?.status ?? 'backlog';
      try {
        await onAdd(
          { gameId: g.id, status, rating: played?.rating ?? null, hoursPlayed: null, priority: null, game: g },
          action === 'saved' ? `${g.title} guardado en ${placeName(status, g)}` : `${g.title} añadido a ${placeName(status, g)}`,
        );
      } catch {
        return;
      }
    } else {
      const undo = () => {
        d.restore(g.id, prev);
        setDone((n) => Math.max(0, n - 1));
      };
      showToast(action === 'dismissed' ? `${g.title} descartado` : 'Saltado: volverá más adelante', undo);
    }
    d.record(g, action);
    setDone((n) => n + 1);
  };

  // Atajos de la recomendación.
  useEffect(() => {
    if (tab !== 'nuevos' || !current || showHistory) return;
    const on = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.ctrlKey || e.metaKey || e.altKey || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (document.querySelector('.scrim')) return;
      const k = e.key.toLowerCase();
      if (k === 'b') void act(current, 'saved');
      else if (k === 'n') void act(current, 'dismissed');
      else if (e.key === 'ArrowRight') void act(current, 'skipped');
      else return;
      e.preventDefault();
    };
    document.addEventListener('keydown', on);
    return () => document.removeEventListener('keydown', on);
  });

  // El panel de filtros se cierra al pulsar fuera o con Escape.
  useEffect(() => {
    if (!showFilters) return;
    const down = (e: MouseEvent) => {
      if (!filtersRef.current?.contains(e.target as Node)) setShowFilters(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setShowFilters(false);
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', key);
    };
  }, [showFilters]);

  const allGenres = useMemo(() => {
    const set = new Set(genresOf(entries));
    for (const c of d.pool?.candidates ?? []) for (const g of c.game.genres) set.add(g);
    for (const g of d.filters.excludedGenres) set.add(g);
    return [...set].sort((a, b) => a.localeCompare(b, 'es'));
  }, [entries, d.pool, d.filters.excludedGenres]);
  const filterCount =
    (d.filters.yearFrom != null || d.filters.yearTo != null ? 1 : 0) + d.filters.excludedGenres.length + (d.filters.minReviews !== DEFAULT_FILTERS.minReviews ? 1 : 0);
  const historyList = Object.entries(d.history)
    .filter(([, h]) => h.action === 'dismissed' || h.action === 'skipped')
    .sort((a, b) => b[1].at - a[1].at);

  const busy = !libraryReady || !d.loaded || (d.fetching && !d.pool);

  return (
    <main className="disc" ref={mainRef} style={{ height: `calc(100vh - ${top}px)` }}>
      <div className="dbar">
        <h1>Descubrir</h1>
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'nuevos'} className={'tab' + (tab === 'nuevos' ? ' on' : '')} onClick={() => setTab('nuevos')}>
            Nuevos para ti {d.pool && <span className="n">{queue.length}</span>}
          </button>
          <button type="button" role="tab" aria-selected={tab === 'ahora'} className={'tab' + (tab === 'ahora' ? ' on' : '')} onClick={() => setTab('ahora')}>
            Qué juego ahora <span className="n">{backlog.length}</span>
          </button>
          <button type="button" role="tab" aria-selected={tab === 'tienda'} className={'tab' + (tab === 'tienda' ? ' on' : '')} onClick={() => setTab('tienda')}>
            Tienda de Steam
          </button>
        </div>
        <span className="spacer" />
        {tab === 'nuevos' && igdb && (
          <>
            {current && (
              <span className="dpos">
                {done + 1} de {done + queue.length}
              </span>
            )}
            <div className="dfwrap" ref={filtersRef}>
              <button type="button" className={'dlink' + (filterCount ? ' on' : '')} onClick={() => setShowFilters((v) => !v)} aria-expanded={showFilters}>
                <Icon d={FILTER_ICON} size={15} width={1.9} />
                Filtros{filterCount ? ` · ${filterCount}` : ''}
              </button>
              {showFilters && (
                <div className="dfilters pop" role="dialog" aria-label="Filtros">
                  <div className="stack">
                    <span className="flabel">Año de lanzamiento</span>
                    <div className="chips">
                      {PRESETS.map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          className={'chip' + (d.filters.yearFrom === p.from && d.filters.yearTo === p.to ? ' on' : '')}
                          onClick={() => d.setFilters({ yearFrom: p.from, yearTo: p.to })}
                        >
                          {p.label}
                        </button>
                      ))}
                      <span className="years">
                        <YearInput value={d.filters.yearFrom} placeholder="desde" onChange={(v) => d.setFilters({ yearFrom: v })} />
                        <span>–</span>
                        <YearInput value={d.filters.yearTo} placeholder="hasta" onChange={(v) => d.setFilters({ yearTo: v })} />
                      </span>
                    </div>
                  </div>
                  <div className="stack">
                    <span className="flabel">
                      Popularidad mínima <span className="opt-note">· reseñas en Steam</span>
                    </span>
                    <div className="chips">
                      {MIN_REVIEWS.map((n) => (
                        <button key={n} type="button" className={'chip' + (d.filters.minReviews === n ? ' on' : '')} onClick={() => d.setFilters({ minReviews: n })}>
                          {n ? `${n.toLocaleString('es')} o más` : 'Sin mínimo'}
                        </button>
                      ))}
                    </div>
                    {d.filters.minReviews > 0 && (
                      <p className="hint">Los juegos que no están en Steam necesitan al menos {igdbMinFor(d.filters.minReviews)} votos en IGDB.</p>
                    )}
                  </div>
                  <div className="stack">
                    <span className="flabel">
                      Excluir géneros <span className="opt-note">· pulsa para ocultarlos</span>
                    </span>
                    <div className="chips">
                      {allGenres.map((g) => {
                        const on = d.filters.excludedGenres.includes(g);
                        return (
                          <button
                            key={g}
                            type="button"
                            className={'chip' + (on ? ' off' : '')}
                            aria-pressed={on}
                            onClick={() => d.setFilters({ excludedGenres: on ? d.filters.excludedGenres.filter((x) => x !== g) : [...d.filters.excludedGenres, g] })}
                          >
                            {on && <Icon d={I.close} size={11} width={2.4} />}
                            {g}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="btnrow">
                    <button type="button" className="ghost" onClick={() => void d.refresh(true)} disabled={d.fetching}>
                      {d.fetching ? 'Buscando…' : 'Buscar más juegos'}
                    </button>
                  </div>
                </div>
              )}
            </div>
            <button type="button" className="dlink" onClick={() => setShowHistory(true)}>
              Descartados · {historyList.length}
            </button>
          </>
        )}
      </div>

      {tab === 'nuevos' && d.error && <p className="hint error dmsg">{d.error}</p>}

      {tab === 'nuevos' &&
        (!igdb ? (
          <Empty
            t="Falta conectar IGDB"
            d="Las recomendaciones salen del catálogo de IGDB. Añade el Client ID y el Client Secret de Twitch en Ajustes → Servicios."
            link={{ href: '#/ajustes', label: 'Ir a Ajustes' }}
          />
        ) : busy || checking ? (
          <Skeleton text={busy ? 'Buscando juegos que encajen con tu biblioteca…' : 'Comprobando reseñas en Steam…'} />
        ) : !hasSeeds && !d.pool?.candidates.length ? (
          <Empty
            t="Aún no hay de dónde tirar"
            d="Valora con 4 o 5 estrellas algunos juegos de tu biblioteca (o márcalos como completados) y aquí aparecerán otros parecidos."
            link={{ href: '#/biblioteca', label: 'Ir a la biblioteca' }}
          />
        ) : current ? (
          <RecView
            key={current.candidate.game.id}
            rec={current}
            palette={palette}
            media={media?.id === current.candidate.game.id ? media.media : null}
            mediaLoading={media?.id !== current.candidate.game.id}
            onAct={(a, p) => void act(current, a, p)}
          />
        ) : (
          <div className="dscroll">
            <div className="empty">
              <p className="t">{filterCount ? 'Nada con estos filtros' : 'Has visto toda esta tanda'}</p>
              <p className="d">
                {filterCount ? 'Prueba a quitar algún filtro o busca más juegos.' : 'Busca más juegos en IGDB. Los que saltaste vuelven a salir pasados unos días.'}
              </p>
              <div className="acts">
                <button type="button" className="primary" onClick={() => void d.refresh(true)} disabled={d.fetching}>
                  {d.fetching ? 'Buscando…' : 'Buscar más'}
                </button>
              </div>
            </div>
          </div>
        ))}

      {tab === 'ahora' && (
        <div className="dscroll">
          {backlog.length ? (
            <div className="sections">
              {solo.length > 0 && (
                <NextList picks={solo} intro="Tu backlog, ordenado por lo que suele gustarte y por la prioridad que le diste." palette={palette} onStart={onStart} onOpen={onOpen} />
              )}
              {duo.length > 0 && <NextList picks={duo} title="Si sois dos" palette={palette} onStart={onStart} onOpen={onOpen} />}
            </div>
          ) : (
            <Empty t="El backlog está vacío" d="Guarda juegos desde «Nuevos para ti» o añádelos a la biblioteca como Backlog." />
          )}
        </div>
      )}

      {tab === 'tienda' && <SteamStoreView entries={entries} igdb={igdb} onAdd={onAdd} />}

      {showHistory && (
        <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && setShowHistory(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="dh-title" onKeyDown={(e) => e.key === 'Escape' && setShowHistory(false)}>
            <div className="modalhead">
              <h2 id="dh-title">Descartados y saltados</h2>
              <button type="button" className="iconbtn" aria-label="Cerrar" onClick={() => setShowHistory(false)} autoFocus>
                <Icon d={I.close} />
              </button>
            </div>
            <div className="modalbody">
              {historyList.length ? (
                <ul className="hlist">
                  {historyList.map(([id, h]) => (
                    <li key={id}>
                      <span className="grow">
                        <b>{h.title}</b>
                        <span className="s">
                          {h.action === 'dismissed' ? 'No me interesa' : 'Saltado'} · {new Date(h.at).toLocaleDateString('es')}
                        </span>
                      </span>
                      <button type="button" className="secondary sm" onClick={() => d.restore(id)}>
                        Recuperar
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="prose">Aún no has descartado ni saltado ningún juego.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

function Empty({ t, d, link }: { t: string; d: string; link?: { href: string; label: string } }) {
  return (
    <div className="dscroll">
      <div className="empty">
        <p className="t">{t}</p>
        <p className="d">{d}</p>
        {link && (
          <div className="acts">
            <a className="ghost" href={link.href}>
              {link.label}
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

function Skeleton({ text }: { text: string }) {
  return (
    <div className="rec" aria-busy="true">
      <aside className="rec-side">
        <div className="rec-cover skeleton" />
      </aside>
      <div className="mg">
        <div className="mg-stage skeleton" />
      </div>
      <section className="rec-info">
        <p className="hint">{text}</p>
      </section>
    </div>
  );
}

function YearInput({ value, placeholder, onChange }: { value: number | null; placeholder: string; onChange: (v: number | null) => void }) {
  const [text, setText] = useState(value == null ? '' : String(value));
  useEffect(() => setText(value == null ? '' : String(value)), [value]);
  const commit = () => {
    const t = text.trim();
    if (!t) return onChange(null);
    const n = Number(t);
    if (Number.isInteger(n) && n >= 1950 && n <= 2100) onChange(n);
    else setText(value == null ? '' : String(value));
  };
  return (
    <input
      className="num"
      inputMode="numeric"
      maxLength={4}
      placeholder={placeholder}
      aria-label={`Año ${placeholder}`}
      value={text}
      onChange={(e) => setText(e.target.value.replace(/\D/g, ''))}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  );
}

const PLAYED: Status[] = ['playing', 'completed', 'abandoned'];
/** Icono de obras (acceso anticipado). */
const EA_ICON = 'M12 3l9 16H3zM12 10v4M12 17v.5';

/** Recomendación visible en tres columnas. */
function RecView({
  rec,
  palette,
  media,
  mediaLoading,
  onAct,
}: {
  rec: Recommendation;
  palette: Palette;
  media: GameMedia | null;
  mediaLoading: boolean;
  onAct: (a: DiscoveryAction, played?: { status: Status; rating: Rating | null }) => void;
}) {
  const g = rec.candidate.game;
  const [played, setPlayed] = useState(false);
  const [status, setStatus] = useState<Status>('completed');
  const [rating, setRating] = useState<Rating | null>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const hours = durationHours(g);
  const year = releaseYear(g);
  const steam = rec.candidate.steam;
  const sLabel = steam ? steamLabel(steam) : null;
  const pct = steam ? positivePct(steam) : null;
  const igdbRating = rec.candidate.igdbRating;
  // Steam manda si ya se ha cargado su ficha; si no, lo que diga IGDB.
  const earlyAccess = media?.steam ? media.steam.earlyAccess : !!rec.candidate.earlyAccess;
  const lead = media?.steam?.lead ?? null;
  const about = media?.steam?.about ?? null;
  const showLead = !!lead && !(about && about.includes(lead.slice(0, 60)));
  const fromSteam = !!(lead || about);

  useEffect(() => {
    primaryRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <article className="rec" aria-label={g.title}>
      <aside className="rec-side">
        <div className="rec-cover cover" style={{ background: coverBg(g, palette) }}>
          <CoverArt game={g} palette={palette} />
          {earlyAccess && <span className="ea-ribbon">Acceso anticipado</span>}
        </div>
        <dl className="rec-stats">
          <div className="rs-steam">
            <dt>Reseñas en Steam</dt>
            {steam && steam.total > 0 ? (
              <>
                <dd className="rs-line">
                  <span className="rs-label">{sLabel ?? 'Pocas reseñas'}</span>
                  {sLabel && <span className="rs-pct">{pct} %</span>}
                </dd>
                {sLabel && (
                  <dd className="rs-bar" aria-hidden="true">
                    <span style={{ width: `${pct}%` }} />
                  </dd>
                )}
                <dd className="rs-count">
                  {steam.total.toLocaleString('es')} {steam.total === 1 ? 'reseña' : 'reseñas'}
                </dd>
              </>
            ) : (
              <dd className="rs-count">{g.externalIds.steamAppId ? 'Sin datos' : 'No está en Steam'}</dd>
            )}
          </div>
          <div className="rs-pair">
            <div>
              <dt>IGDB</dt>
              <dd className="rs-big">{igdbRating != null ? Math.round(igdbRating) : '—'}</dd>
            </div>
            <div>
              <dt>Duración</dt>
              <dd className="rs-big">{hours != null ? fmtDuration(hours) : '—'}</dd>
            </div>
          </div>
        </dl>
      </aside>

      <MediaGallery media={media} loading={mediaLoading} title={g.title} />

      <section className="rec-info" aria-label="Información">
        <div className="rec-head">
          {earlyAccess && (
            <span className="ea-tag" title="Aún en desarrollo: puede cambiar mucho o no llegar a terminarse.">
              <Icon d={EA_ICON} size={13} width={2.2} /> Acceso anticipado
            </span>
          )}
          <span className="rec-meta">{[year, ...g.genres.slice(0, 3)].filter(Boolean).join(' · ')}</span>
          <h2 className="rec-title">{g.title}</h2>
          {g.developers.length > 0 && <span className="rec-dev">{g.developers.slice(0, 2).join(' · ')}</span>}
        </div>

        <div className="rec-why">
          <span className="lbl">Por qué te lo recomendamos</span>
          {rec.reasons.map((r, i) => (
            <div key={i} className="why">
              <span className="dot" aria-hidden="true" />
              <span>
                <ReasonText r={r} />
              </span>
            </div>
          ))}
        </div>

        <div className="rec-desc">
          {mediaLoading ? (
            <p className="desc-wait">Cargando descripción…</p>
          ) : fromSteam ? (
            <>
              {showLead && <p className="desc-lead">{lead}</p>}
              {about && <p>{about}</p>}
            </>
          ) : (
            g.description && (
              <>
                <p>{g.description}</p>
                <span className="desc-src">Descripción de IGDB, solo disponible en inglés.</span>
              </>
            )
          )}
          {g.tags.length > 0 && (
            <div className="tagrow">
              {g.tags.slice(0, 8).map((t) => (
                <span key={t} className="tagchip">
                  {t}
                </span>
              ))}
            </div>
          )}
          {g.platforms.length > 0 && <span className="rec-plat">{g.platforms.join(' · ')}</span>}
        </div>

        <div className="rec-acts">
          {played && (
            <div className="rec-played pop">
              <div className="segs" role="radiogroup" aria-label="Estado">
                {PLAYED.map((s) => (
                  <button key={s} type="button" role="radio" aria-checked={status === s} className={'seg' + (status === s ? ' on' : '')} onClick={() => setStatus(s)}>
                    {STATUS_META[s].one}
                  </button>
                ))}
              </div>
              <div className="rec-rate">
                <span className="flabel">Tu nota (opcional)</span>
                <Stars value={rating} onSet={(n) => setRating(rating === n ? null : n)} size={18} large label="Tu nota" />
              </div>
              <button type="button" className="secondary sm" onClick={() => onAct('played', { status, rating })}>
                Añadir a {STATUS_META[status].many}
              </button>
            </div>
          )}
          <button type="button" ref={primaryRef} className="primary dbtn" onClick={() => onAct('saved')}>
            <Icon d={I.plus} size={16} width={2.2} /> Guardar en Backlog <span className="k">B</span>
          </button>
          <div className="rec-acts2">
            <button type="button" className="dbtn dsec" onClick={() => onAct('dismissed')}>
              No me interesa <span className="k">N</span>
            </button>
            <button type="button" className="dbtn dter" onClick={() => onAct('skipped')}>
              Saltar <span className="k">→</span>
            </button>
          </div>
          <div className="rec-links">
            <button type="button" className="ghost" aria-expanded={played} onClick={() => setPlayed((v) => !v)}>
              Ya lo he jugado
            </button>
            {g.externalIds.igdbId && (
              <a className="dlink" href={igdbGameUrl(g.externalIds.igdbId)} target="_blank" rel="noreferrer">
                IGDB
              </a>
            )}
            {g.externalIds.steamAppId && (
              <a className="dlink" href={steamStoreUrl(g.externalIds.steamAppId)} target="_blank" rel="noreferrer">
                Steam
              </a>
            )}
          </div>
        </div>
      </section>
    </article>
  );
}

function NextList({
  picks,
  title,
  intro,
  palette,
  onStart,
  onOpen,
}: {
  picks: ReturnType<typeof rankBacklog>;
  title?: string;
  intro?: string;
  palette: Palette;
  onStart: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? picks : picks.slice(0, 6);
  return (
    <div className="section">
      {title && <h2>{title}</h2>}
      {intro && <p className="prose">{intro}</p>}
      <ol className="nextlist">
        {shown.map(({ entry: e, reasons }, i) => (
          <li key={e.gameId} className={'next' + (i === 0 ? ' first' : '')}>
            <button type="button" className="cover" style={{ background: coverBg(e.game, palette) }} onClick={() => onOpen(e.gameId)} aria-label={`Ver ficha de ${e.game.title}`}>
              <CoverArt game={e.game} palette={palette} showTitle={false} />
            </button>
            <div className="txt">
              <b className="t">{e.game.title}</b>
              <span className="s">{[releaseYear(e.game), ...e.game.genres.slice(0, 2)].filter(Boolean).join(' · ')}</span>
              <span className="why">
                {reasons.map((r, j) => (
                  <span key={j}>
                    {j > 0 && ' · '}
                    <ReasonText r={r} />
                  </span>
                ))}
              </span>
            </div>
            <button type="button" className={i === 0 ? 'primary' : 'secondary sm'} onClick={() => onStart(e.gameId)}>
              Empezar
            </button>
          </li>
        ))}
      </ol>
      {picks.length > 6 && (
        <button type="button" className="ghost" onClick={() => setAll((v) => !v)} style={{ alignSelf: 'flex-start' }}>
          {all ? 'Ver menos' : `Ver los ${picks.length}`}
        </button>
      )}
    </div>
  );
}
