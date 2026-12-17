import type * as React from 'react';
import type { LibraryEntry, Priority, Rating, Status } from '../../domain/types';
import { PRIORITY_LABEL, STATUSES, STATUS_META } from '../../domain/types';
import type { Palette } from '../theme';
import { CoverArt, I, Icon, Stars, coverBg, SteamIcon } from './primitives';
import { steamStoreUrl } from '../../catalog/links';
import { durationHours } from '../../domain/library';

export interface CardActions {
  setStatus(gameId: string, s: Status): void;
  rate(gameId: string, n: Rating | null, exact?: boolean): void;
  setPriority(gameId: string, p: Priority): void;
  toggleForTwo(gameId: string): void;
  remove(gameId: string): void;
  openDetail(gameId: string): void;
}

interface Props {
  entry: LibraryEntry;
  palette: Palette;
  index: number;
  menuOpen: boolean;
  onToggleMenu(gameId: string): void;
  onKey(e: React.KeyboardEvent<HTMLButtonElement>, gameId: string): void;
  actions: CardActions;
  /** Sustituye a la duración y la nota (p. ej. la fecha en Lanzamientos). */
  note?: string;
}

/** Duración estimada (IGDB o playtime de RAWG): «≈ 22 h». */
export const fmtDuration = (h: number) => `≈ ${h.toLocaleString('es', { maximumFractionDigits: 1 })} h`;

const PRIORITY_LEVEL: Record<Priority, number> = { low: 1, medium: 2, high: 3 };

/** Prioridad del Backlog en poco sitio: barras de señal (1 baja, 2 media, 3 alta). */
function PriorityBars({ p }: { p: Priority }) {
  const n = PRIORITY_LEVEL[p];
  const label = 'Prioridad ' + PRIORITY_LABEL[p].toLowerCase();
  return (
    <span className={'prio prio-' + p} title={label} role="img" aria-label={label}>
      {[1, 2, 3].map((i) => (
        <i key={i} className={i <= n ? 'on' : ''} style={{ height: 3 + i * 3 }} />
      ))}
    </span>
  );
}

export function GameCard({ entry: e, palette, index, menuOpen, onToggleMenu, onKey, actions, note }: Props) {
  const so = STATUS_META[e.status];
  const meta: string[] = [];
  const dur = durationHours(e.game);
  if (dur != null) meta.push(fmtDuration(dur));
  // En el Backlog no hay valoración propia: se muestra la de IGDB.
  if (e.status === 'backlog' && e.game.igdbRating != null) meta.push(`IGDB ${Math.round(e.game.igdbRating)}`);

  return (
    <div className={'card' + (menuOpen ? ' is-open' : '')} style={{ animationDelay: `${Math.min(index, 24) * 16}ms` }}>
      <div className="coverwrap">
        <button
          type="button"
          className="cover"
          data-cover={e.gameId}
          onClick={(ev) => {
            ev.stopPropagation();
            onToggleMenu(e.gameId);
          }}
          onKeyDown={(ev) => onKey(ev, e.gameId)}
          aria-label={`${e.game.title}, ${so.one}${e.game.earlyAccess ? ', acceso anticipado' : ''}. Intro para editar`}
          aria-expanded={menuOpen}
          style={{ background: coverBg(e.game, palette) }}
        >
          <CoverArt game={e.game} palette={palette} />
          {e.game.earlyAccess && (
            <span className="ea-badge" title="Acceso anticipado: aún en desarrollo, puede cambiar mucho o no llegar a terminarse.">
              Acceso anticipado
            </span>
          )}
        </button>
        <div className="actions" role="group" aria-label="Acciones rápidas">
          {STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              className={'act' + (e.status === s ? ' on' : '')}
              onClick={() => actions.setStatus(e.gameId, s)}
              aria-label={`Mover a ${STATUS_META[s].one}`}
              title={STATUS_META[s].one}
              aria-pressed={e.status === s}
            >
              <Icon d={STATUS_META[s].icon} size={15} width={1.9} />
            </button>
          ))}
          {e.game.externalIds.steamAppId && (
            <a
              className="act"
              href={steamStoreUrl(e.game.externalIds.steamAppId)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Abrir ${e.game.title} en Steam (pestaña nueva)`}
              title="Abrir en Steam"
            >
              <SteamIcon />
            </a>
          )}
          <button
            type="button"
            className="act"
            data-more="1"
            onClick={(ev) => {
              ev.stopPropagation();
              onToggleMenu(e.gameId);
            }}
            aria-label="Más opciones"
            title="Más opciones"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <circle cx="6" cy="12" r="1.6" />
              <circle cx="12" cy="12" r="1.6" />
              <circle cx="18" cy="12" r="1.6" />
            </svg>
          </button>
        </div>
        {menuOpen && <EditPopover entry={e} actions={actions} />}
      </div>
      <div className="cardinfo">
        <span className="cardtitle" title={e.game.title}>
          {e.game.title}
        </span>
        <div className="cardmeta">
          {/* En el Backlog no se valora: aún no se ha jugado. */}
          {e.status !== 'backlog' && (
            <Stars value={e.rating} onSet={(n) => actions.rate(e.gameId, n)} label={e.rating ? `Valoración: ${e.rating} de 5` : 'Sin valorar'} />
          )}
          {e.status === 'backlog' && e.priority && <PriorityBars p={e.priority} />}
          {note && e.forTwo && (
            <span className="fortwo" role="img" aria-label="Para dos" title="Para dos">
              <Icon d={I.two} size={14} width={1.9} />
            </span>
          )}
          {(note || meta.length > 0) && <span className="meta">{note ?? meta.join(' · ')}</span>}
        </div>
      </div>
    </div>
  );
}

function EditPopover({ entry: e, actions }: { entry: LibraryEntry; actions: CardActions }) {

  return (
    <div className="pop editpop" data-pop="1" role="dialog" aria-label={`Editar ${e.game.title}`}>
      <div className="menu-label">Estado</div>
      {STATUSES.map((s) => {
        const on = e.status === s;
        return (
          <button key={s} type="button" className="row" onClick={() => actions.setStatus(e.gameId, s)} aria-pressed={on}>
            <Icon d={STATUS_META[s].icon} size={15} width={1.9} style={{ color: 'var(--muted)' }} />
            <span className="grow">{STATUS_META[s].one}</span>
            {on ? <Icon d={I.check} size={15} width={2.2} style={{ color: 'var(--accentink)' }} /> : <kbd>{STATUS_META[s].key.toUpperCase()}</kbd>}
          </button>
        );
      })}
      {e.status === 'backlog' && (
        <>
          <div className="menu-label" style={{ paddingTop: 10 }}>
            Prioridad
          </div>
          <div className="segs" role="group" aria-label="Prioridad">
            {(['low', 'medium', 'high'] as Priority[]).map((p) => (
              <button key={p} type="button" className={'seg' + (e.priority === p ? ' on' : '')} onClick={() => actions.setPriority(e.gameId, p)} aria-pressed={e.priority === p}>
                {PRIORITY_LABEL[p]}
              </button>
            ))}
          </div>
          <button type="button" className="row" onClick={() => actions.toggleForTwo(e.gameId)} aria-pressed={!!e.forTwo}>
            <Icon d={I.two} size={15} width={1.9} style={{ color: 'var(--muted)' }} />
            <span className="grow">Para dos</span>
            {e.forTwo && <Icon d={I.check} size={15} width={2.2} style={{ color: 'var(--accentink)' }} />}
          </button>
        </>
      )}
      <div className="hoursrow">
        <span>Duración</span>
        <span className="dur" title={e.game.timeToBeat?.normally != null ? 'Partida normal según IGDB' : 'Media de horas de los usuarios de RAWG'}>
          {durationHours(e.game) != null ? fmtDuration(durationHours(e.game)!) : '—'}
        </span>
      </div>
      <div className="menu-sep" aria-hidden="true" />
      <button type="button" className="row" onClick={() => actions.openDetail(e.gameId)}>
        <Icon d={I.info} size={15} width={1.8} />
        Ver ficha, carátula y tiempos
      </button>
      <button type="button" className="row danger" onClick={() => actions.remove(e.gameId)}>
        <Icon d={I.trash} size={15} width={1.8} />
        Quitar de la biblioteca
      </button>
    </div>
  );
}
