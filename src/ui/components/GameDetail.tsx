import { useEffect, useRef, useState } from 'react';
import { rawgGameUrl, steamStoreUrl } from '../../catalog/links';
import { releaseYear } from '../../domain/library';
import type { LibraryEntry } from '../../domain/types';
import { PRIORITY_LABEL, STATUS_META } from '../../domain/types';
import type { Palette } from '../theme';
import { fmtDuration } from './GameCard';
import { CoverArt, I, Icon, Stars, SteamIcon, coverBg } from './primitives';

/** Ficha de un juego de la biblioteca: carátula, datos del catálogo, estado y enlaces. */
export function GameDetail({ entry: e, palette, onClose }: { entry: LibraryEntry; palette: Palette; onClose(): void }) {
  const g = e.game;
  const closeRef = useRef<HTMLButtonElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => closeRef.current?.focus(), []);

  const facts: [string, string][] = [];
  const year = releaseYear(g);
  if (year) facts.push(['Lanzamiento', year]);
  if (g.developers.length) facts.push(['Desarrollo', g.developers.slice(0, 3).join(', ')]);
  if (g.genres.length) facts.push(['Géneros', g.genres.slice(0, 4).join(', ')]);
  if (g.platforms.length) facts.push(['Plataformas', g.platforms.slice(0, 6).join(', ')]);
  if (g.estimatedHours != null) facts.push(['Duración', fmtDuration(g.estimatedHours)]);

  const status = STATUS_META[e.status].one + (e.status === 'backlog' && e.priority ? ` · prioridad ${PRIORITY_LABEL[e.priority].toLowerCase()}` : '');
  const long = (g.description?.length ?? 0) > 420;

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
            onClose();
          }
        }}
      >
        <div className="gd-top">
          <span className="cover" aria-hidden="true" style={{ background: coverBg(g, palette) }}>
            <CoverArt game={g} palette={palette} />
          </span>
          <div className="gd-info">
            <h2 id="gd-title">{g.title}</h2>
            <span className="gd-status">
              <span className="dot" aria-hidden="true" style={{ background: `var(--dot-${e.status})` }} />
              {status}
            </span>
            <Stars value={e.rating} label={e.rating ? `Valoración: ${e.rating} de 5` : 'Sin valorar'} size={16} />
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
        {(facts.length > 0 || g.description || g.tags.length > 0) && (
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
                {g.tags.slice(0, 12).map((t) => (
                  <span key={t} className="tag">
                    {t}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
