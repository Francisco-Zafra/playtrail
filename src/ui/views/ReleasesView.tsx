import { useRef } from 'react';
import { groupReleases, countdownLabel, todayIso } from '../../domain/releases';
import type { LibraryEntry } from '../../domain/types';
import { useCardKeys } from '../cardKeys';
import { GameCard, type CardActions } from '../components/GameCard';
import { I, Icon } from '../components/primitives';
import type { Palette } from '../theme';

interface Props {
  /** Solo los juegos del Backlog que aún no han salido. */
  entries: LibraryEntry[];
  loading: boolean;
  error: string | null;
  palette: Palette;
  actions: CardActions;
  menuFor: string | null;
  setMenuFor(id: string | null): void;
  openAdd(): void;
}

/** Lanzamientos: lo que tienes en el Backlog y todavía no ha salido, por fecha. */
export function ReleasesView({ entries, loading, error, palette, actions, menuFor, setMenuFor, openAdd }: Props) {
  const rootRef = useRef<HTMLElement>(null);
  const onCardKey = useCardKeys(rootRef, actions);
  const today = todayIso();
  const groups = groupReleases(entries);

  return (
    <main className="main" ref={rootRef}>
      <div className="titlerow">
        <h1>Lanzamientos</h1>
        {!loading && <span className="count">{entries.length === 1 ? '1 juego' : `${entries.length} juegos`}</span>}
      </div>
      <p className="prose">Juegos de tu Backlog que aún no han salido. El día de su lanzamiento pasan solos al Backlog de la biblioteca.</p>

      {error && (
        <p className="hint error" role="alert" style={{ margin: 0 }}>
          No se pudo cargar la biblioteca: {error}
        </p>
      )}

      {groups.length > 0 && (
        <div className="sections">
          {groups.map((g) => (
            <section key={g.key} className="section" aria-label={g.label}>
              <h2>
                <span>{g.label}</span>
                <span className="count">{g.entries.length}</span>
                <span className="rule" aria-hidden="true" />
              </h2>
              <div className="grid">
                {g.entries.map((e, i) => (
                  <GameCard
                    key={e.gameId}
                    entry={e}
                    palette={palette}
                    index={i}
                    menuOpen={menuFor === e.gameId}
                    onToggleMenu={(id) => setMenuFor(menuFor === id ? null : id)}
                    onKey={onCardKey}
                    actions={actions}
                    note={countdownLabel(e.game.releaseDate, today)}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {!loading && !error && entries.length === 0 && (
        <div className="empty">
          <p className="t">No esperas ningún lanzamiento</p>
          <p className="d">Añade al Backlog un juego que aún no haya salido y aparecerá aquí con su fecha.</p>
          <div className="acts">
            <button type="button" className="primary" onClick={openAdd}>
              <Icon d={I.plus} />
              Añadir juego
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
