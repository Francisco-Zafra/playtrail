import { useEffect, useRef, useState } from 'react';
import { IgdbError } from '../../catalog/igdb';
import { rawgGameUrl, steamStoreUrl } from '../../catalog/links';
import { SgdbError, type SgdbGame, type SgdbImage, type SgdbKind } from '../../catalog/steamgriddb';
import { steamCoverUrl } from '../../catalog/wikidata';
import { durationHours, releaseYear } from '../../domain/library';
import { isUpcoming, releaseLabel } from '../../domain/releases';
import type { CatalogGame, LibraryEntry } from '../../domain/types';
import { PRIORITY_LABEL, STATUS_META } from '../../domain/types';
import type { Services } from '../../state/services';
import type { Palette } from '../theme';
import { fmtDuration } from './GameCard';
import { CoverArt, I, Icon, Stars, SteamIcon, coverBg } from './primitives';

interface Props {
  entry: LibraryEntry;
  palette: Palette;
  services: Services;
  /** Cambio elegido por el usuario (se puede deshacer). */
  onPatchGame(gameId: string, patch: Partial<CatalogGame>, text: string): void;
  /** Datos obtenidos de un servicio (sin aviso). */
  onEnrich(gameId: string, patch: Partial<CatalogGame>): Promise<void>;
  onClose(): void;
}

/** Ficha de un juego de la biblioteca: carátula, datos del catálogo, estado, enlaces y arte. */
export function GameDetail({ entry: e, palette, services, onPatchGame, onEnrich, onClose }: Props) {
  const g = e.game;
  const closeRef = useRef<HTMLButtonElement>(null);
  const [more, setMore] = useState(false);
  const [picker, setPicker] = useState<Extract<SgdbKind, 'grids' | 'logos'> | null>(null);
  const [ttb, setTtb] = useState<{ busy: boolean; msg?: string }>({ busy: false });
  useEffect(() => closeRef.current?.focus(), []);

  const facts: [string, string][] = [];
  const year = isUpcoming(e) ? releaseLabel(g.releaseDate) : releaseYear(g);
  if (year) facts.push(['Lanzamiento', year]);
  if (g.developers.length) facts.push(['Desarrollo', g.developers.slice(0, 3).join(', ')]);
  if (g.genres.length) facts.push(['Géneros', g.genres.slice(0, 4).join(', ')]);
  if (g.igdbRating != null) {
    const n = g.igdbRatingCount;
    facts.push(['Nota (IGDB)', `${Math.round(g.igdbRating)} / 100` + (n ? ` · ${n.toLocaleString('es-ES')} ${n === 1 ? 'voto' : 'votos'}` : '')]);
  }
  if (g.platforms.length) facts.push(['Plataformas', g.platforms.slice(0, 6).join(', ')]);
  const t = g.timeToBeat;
  if (t) {
    if (t.hastily != null) facts.push(['Historia (IGDB)', fmtDuration(t.hastily)]);
    if (t.normally != null) facts.push(['Normal (IGDB)', fmtDuration(t.normally)]);
    if (t.completely != null) facts.push(['Al 100 % (IGDB)', fmtDuration(t.completely)]);
  } else if (durationHours(g) != null) facts.push(['Duración (RAWG)', fmtDuration(durationHours(g)!)]);

  const status = STATUS_META[e.status].one + (e.status === 'backlog' && e.priority ? ` · prioridad ${PRIORITY_LABEL[e.priority].toLowerCase()}` : '');
  const long = (g.description?.length ?? 0) > 420;

  const fetchTimes = async () => {
    if (!services.igdb) return;
    setTtb({ busy: true });
    try {
      const r = await services.igdb.lookup(g);
      if (!r) {
        setTtb({ busy: false, msg: 'IGDB no tiene este juego (o el título no coincide).' });
        return;
      }
      await onEnrich(e.gameId, { timeToBeat: r.timeToBeat, externalIds: { igdbGameId: r.igdbGameId } });
      setTtb({ busy: false, msg: r.timeToBeat ? undefined : 'IGDB aún no tiene tiempos de este juego.' });
    } catch (err) {
      setTtb({ busy: false, msg: err instanceof IgdbError ? `IGDB: ${err.message}.` : 'No se pudo consultar IGDB.' });
    }
  };

  return (
    <div className="scrim" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div
        className="modal gdetail"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gd-title"
        onKeyDown={(ev) => {
          if (ev.key === 'Escape') {
            ev.stopPropagation();
            if (picker) setPicker(null);
            else onClose();
          }
        }}
      >
        <div className="gd-top">
          <span className="cover" aria-hidden="true" style={{ background: coverBg(g, palette) }}>
            <CoverArt game={g} palette={palette} />
          </span>
          <div className="gd-info">
            {g.earlyAccess && (
              <span className="ea-tag" title="Aún en desarrollo: puede cambiar mucho o no llegar a terminarse.">
                Acceso anticipado
              </span>
            )}
            <h2 id="gd-title">{g.title}</h2>
            <span className="gd-status">
              <span className="dot" aria-hidden="true" style={{ background: `var(--dot-${e.status})` }} />
              {status}
            </span>
            {e.status !== 'backlog' && <Stars value={e.rating} label={e.rating ? `Valoración: ${e.rating} de 5` : 'Sin valorar'} size={16} />}
            <div className="gd-links">
              {g.externalIds.steamAppId && (
                <a className="gd-link steam" href={steamStoreUrl(g.externalIds.steamAppId)} target="_blank" rel="noopener noreferrer">
                  <SteamIcon size={16} />
                  Abrir en Steam
                </a>
              )}
              {g.externalIds.rawgSlug && (
                <a className="gd-link" href={rawgGameUrl(g.externalIds.rawgSlug)} target="_blank" rel="noopener noreferrer">
                  Ver en RAWG
                </a>
              )}
            </div>
          </div>
          <button ref={closeRef} type="button" className="iconbtn gd-close" aria-label="Cerrar" onClick={onClose}>
            <Icon d={I.close} />
          </button>
        </div>

        {picker && services.sgdb ? (
          <ArtPicker
            kind={picker}
            game={g}
            services={services}
            onEnrich={(patch) => onEnrich(e.gameId, patch)}
            onPick={(patch, text) => {
              onPatchGame(e.gameId, patch, `${g.title} · ${text}`);
              setPicker(null);
            }}
            onBack={() => setPicker(null)}
          />
        ) : (
          <div className="modalbody gd-body">
            {facts.length > 0 && (
              <dl className="gd-facts">
                {facts.map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            )}
            {g.description && (
              <div>
                <p className={'gd-desc' + (long && !more ? ' clamp' : '')}>{g.description}</p>
                {long && (
                  <button type="button" className="ghost" onClick={() => setMore((m) => !m)}>
                    {more ? 'Ver menos' : 'Ver más'}
                  </button>
                )}
              </div>
            )}
            {g.tags.length > 0 && (
              <div className="gd-tags">
                {g.tags.slice(0, 12).map((tag) => (
                  <span key={tag} className="tag">
                    {tag}
                  </span>
                ))}
              </div>
            )}
            <div className="gd-tools">
              {services.sgdb ? (
                <>
                  <button type="button" className="secondary sm" onClick={() => setPicker('grids')}>
                    Cambiar carátula
                  </button>
                  <button type="button" className="secondary sm" onClick={() => setPicker('logos')}>
                    {g.logoUrl ? 'Cambiar logo' : 'Elegir logo'}
                  </button>
                </>
              ) : (
                <a className="gd-hint" href="#/ajustes" onClick={onClose}>
                  Configura SteamGridDB en Ajustes para elegir carátula y logo
                </a>
              )}
              {services.igdb ? (
                <button type="button" className="secondary sm" disabled={ttb.busy} onClick={() => void fetchTimes()}>
                  {ttb.busy ? 'Consultando IGDB…' : t ? 'Actualizar tiempos' : 'Tiempos de IGDB'}
                </button>
              ) : (
                <a className="gd-hint" href="#/ajustes" onClick={onClose}>
                  Configura IGDB en Ajustes para ver cuánto se tarda
                </a>
              )}
            </div>
            {ttb.msg && (
              <p className="hint" role="status" style={{ margin: 0 }}>
                {ttb.msg}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const KIND_TEXT = {
  grids: { title: 'Elige una carátula', empty: 'SteamGridDB no tiene carátulas verticales de este juego.' },
  logos: { title: 'Elige un logo', empty: 'SteamGridDB no tiene logos de este juego.' },
};

type PickerState =
  | { step: 'loading' }
  | { step: 'choose-game'; games: SgdbGame[] }
  | { step: 'images'; images: SgdbImage[] }
  | { step: 'error'; text: string };

/** Galería de SteamGridDB para elegir carátula o logo. */
function ArtPicker({
  kind,
  game: g,
  services,
  onEnrich,
  onPick,
  onBack,
}: {
  kind: 'grids' | 'logos';
  game: CatalogGame;
  services: Services;
  onEnrich(patch: Partial<CatalogGame>): Promise<void>;
  onPick(patch: Partial<CatalogGame>, text: string): void;
  onBack(): void;
}) {
  const sgdb = services.sgdb!;
  const [state, setState] = useState<PickerState>({ step: 'loading' });
  const [gameId, setGameId] = useState<number | null>(g.externalIds.sgdbId ? Number(g.externalIds.sgdbId) : null);

  useEffect(() => {
    const ctrl = new AbortController();
    const fail = (err: unknown) => {
      if ((err as Error).name === 'AbortError') return;
      setState({ step: 'error', text: err instanceof SgdbError ? `SteamGridDB: ${err.message}.` : 'No se pudo consultar SteamGridDB.' });
    };
    (async () => {
      setState({ step: 'loading' });
      let id = gameId;
      if (id == null) {
        const hit = await sgdb.match(g, ctrl.signal);
        if (!hit) {
          setState({ step: 'choose-game', games: (await sgdb.search(g.title, ctrl.signal)).slice(0, 8) });
          return;
        }
        id = hit.id;
        setGameId(id);
        void onEnrich({ externalIds: { sgdbId: String(id) } }).catch(() => {});
      }
      setState({ step: 'images', images: await sgdb.images(kind, id, ctrl.signal) });
    })().catch(fail);
    return () => ctrl.abort();
  }, [kind, gameId, sgdb]);

  const extra: { label: string; patch: Partial<CatalogGame>; text: string }[] = [];
  if (kind === 'grids' && g.externalIds.steamAppId) extra.push({ label: 'Usar la de Steam', patch: { coverUrl: steamCoverUrl(g.externalIds.steamAppId) }, text: 'carátula de Steam' });
  if (kind === 'logos' && g.logoUrl) extra.push({ label: 'Quitar logo elegido', patch: { logoUrl: null }, text: 'logo de Steam' });

  return (
    <div className="modalbody gd-body">
      <div className="gd-pickhead">
        <button type="button" className="ghost" onClick={onBack}>
          ← Volver a la ficha
        </button>
        <strong>{KIND_TEXT[kind].title}</strong>
        <span className="grow" />
        {extra.map((x) => (
          <button key={x.label} type="button" className="ghost" onClick={() => onPick(x.patch, x.text)}>
            {x.label}
          </button>
        ))}
      </div>
      {state.step === 'loading' && <p className="hint">Buscando en SteamGridDB…</p>}
      {state.step === 'error' && (
        <p className="hint error" role="alert">
          {state.text}
        </p>
      )}
      {state.step === 'choose-game' &&
        (state.games.length ? (
          <div className="stack">
            <p className="hint" style={{ margin: 0 }}>
              ¿Cuál de estos es «{g.title}»?
            </p>
            {state.games.map((x) => (
              <button
                key={x.id}
                type="button"
                className="secondary sm gd-gamechoice"
                onClick={() => {
                  setGameId(x.id);
                  void onEnrich({ externalIds: { sgdbId: String(x.id) } }).catch(() => {});
                }}
              >
                {x.name}
                {x.year ? ` (${x.year})` : ''}
              </button>
            ))}
          </div>
        ) : (
          <p className="hint">SteamGridDB no encuentra «{g.title}».</p>
        ))}
      {state.step === 'images' &&
        (state.images.length ? (
          <div className={'gd-art ' + kind}>
            {state.images.slice(0, 48).map((img) => {
              const on = kind === 'grids' ? g.coverUrl === img.url : g.logoUrl === img.url;
              return (
                <button
                  key={img.id}
                  type="button"
                  className={on ? 'on' : ''}
                  aria-pressed={on}
                  title={`${img.width}×${img.height}${img.style ? ' · ' + img.style : ''}`}
                  onClick={() => onPick(kind === 'grids' ? { coverUrl: img.url } : { logoUrl: img.url }, kind === 'grids' ? 'carátula cambiada' : 'logo cambiado')}
                >
                  <img src={img.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" />
                </button>
              );
            })}
          </div>
        ) : (
          <p className="hint">{KIND_TEXT[kind].empty}</p>
        ))}
      <p className="attrib" style={{ margin: 0 }}>
        Imágenes de{' '}
        <a href="https://www.steamgriddb.com/" target="_blank" rel="noreferrer">
          SteamGridDB
        </a>
        .
      </p>
    </div>
  );
}
