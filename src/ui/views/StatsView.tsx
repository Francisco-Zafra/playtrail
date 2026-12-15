import { countByStatus, durationHours } from '../../domain/library';
import { isUpcoming } from '../../domain/releases';
import type { LibraryEntry } from '../../domain/types';
import { STATUSES, STATUS_META } from '../../domain/types';
import type { Tokens } from '../theme';

/** Estadísticas sencillas: recuentos por estado, duración del Backlog y géneros. */
export function StatsView({ entries, tokens }: { entries: LibraryEntry[]; tokens: Tokens }) {
  const upcoming = entries.filter((e) => isUpcoming(e));
  const counts = countByStatus(entries.filter((e) => !isUpcoming(e)));
  // Tiempo estimado (IGDB o playtime de RAWG) de lo que queda en el Backlog.
  const pending = entries.filter((e) => e.status === 'backlog' && !isUpcoming(e) && durationHours(e.game) != null);
  const hours = pending.reduce((s, e) => s + (durationHours(e.game) ?? 0), 0);
  const rated = entries.filter((e) => e.rating != null);

  const genreCount = new Map<string, number>();
  for (const e of entries) for (const g of e.game.genres) genreCount.set(g, (genreCount.get(g) ?? 0) + 1);
  const topGenres = [...genreCount.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es')).slice(0, 10);
  const max = topGenres[0]?.[1] ?? 1;
  const fmt = (n: number) => n.toLocaleString('es', { maximumFractionDigits: 1 });

  return (
    <main className="main page">
      <div className="titlerow">
        <h1>Estadísticas</h1>
        <span className="count">{entries.length === 1 ? '1 juego' : `${entries.length} juegos`}</span>
      </div>
      <div className="statgrid">
        {STATUSES.map((s) => (
          <div className="stat" key={s}>
            <span className="v">{counts[s]}</span>
            <span className="l">
              <span className="dot" style={{ background: tokens.dots[s] }} aria-hidden="true" />
              {STATUS_META[s].many}
            </span>
          </div>
        ))}
        <div className="stat">
          <span className="v">{upcoming.length}</span>
          <span className="l">Lanzamientos pendientes</span>
        </div>
        <div className="stat">
          <span className="v">≈ {fmt(hours)} h</span>
          <span className="l">
            Duración del Backlog · {pending.length} {pending.length === 1 ? 'juego' : 'juegos'} con dato
          </span>
        </div>
        <div className="stat">
          <span className="v">{rated.length}</span>
          <span className="l">Juegos valorados</span>
        </div>
      </div>
      <div className="block">
        <h2 className="h2">Géneros más frecuentes</h2>
        {topGenres.length === 0 ? (
          <p className="prose">Aún no hay géneros registrados. Los juegos añadidos desde el catálogo los incluyen cuando la fuente los tiene.</p>
        ) : (
          <div className="bars">
            {topGenres.map(([g, n]) => (
              <div className="bar" key={g}>
                <span className="name" title={g}>
                  {g}
                </span>
                <span className="track" aria-hidden="true">
                  <span className="fill" style={{ display: 'block', width: `${(n / max) * 100}%` }} />
                </span>
                <span className="n">{n}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
