import { describe, expect, it } from 'vitest';
import { fillGaps, hasGaps, Igdb } from '../../src/catalog/igdb';
import { rankBacklog } from '../../src/domain/recommend';
import { countdownLabel, groupReleases, isUnreleased, isUpcoming, needsDateCheck, placeName, releaseLabel } from '../../src/domain/releases';
import { entry, game } from './fixtures';

const T = '2026-12-15';
const igdb = (releaseDate: string | null, over = {}) => game({ source: 'igdb', releaseDate, ...over });

describe('juegos por salir', () => {
  it('compara la fecha con la precisión que tenga', () => {
    expect(isUnreleased(igdb('2026-12-16'), T)).toBe(true);
    expect(isUnreleased(igdb('2026-12-15'), T)).toBe(false);
    expect(isUnreleased(igdb('2027-01'), T)).toBe(true);
    expect(isUnreleased(igdb('2026-12'), T)).toBe(false);
    expect(isUnreleased(igdb('2027'), T)).toBe(true);
    expect(isUnreleased(igdb('2026'), T)).toBe(false);
  });

  it('sin fecha: por anunciar en IGDB, RAWG y Steam; desconocida en el resto', () => {
    expect(isUnreleased(igdb(null), T)).toBe(true);
    expect(isUnreleased(game({ source: 'rawg', releaseDate: null }), T)).toBe(true);
    expect(isUnreleased(game({ source: 'manual', id: 'm-steam10', releaseDate: null }), T)).toBe(true);
    expect(isUnreleased(game({ source: 'manual', id: 'm-steam10', releaseDate: '2026' }), T)).toBe(true);
    expect(isUnreleased(game({ source: 'manual', id: 'm-abc', releaseDate: null }), T)).toBe(false);
    expect(isUnreleased(game({ source: 'wikidata', releaseDate: null }), T)).toBe(false);
  });

  it('solo cuenta el Backlog', () => {
    const g = igdb('2999-01-01');
    expect(isUpcoming(entry({ game: g }), T)).toBe(true);
    expect(isUpcoming(entry({ game: g, status: 'playing' }), T)).toBe(false);
    expect(placeName('backlog', g)).toBe('Lanzamientos');
    expect(placeName('playing', g)).toBe('Jugando');
    expect(placeName('backlog', igdb('2017-02-24'))).toBe('Backlog');
  });

  it('no los propone en «Qué juego ahora»', () => {
    const list = [entry({ gameId: 'a', game: igdb('2999-01-01') }), entry({ gameId: 'b', game: igdb('2017-02-24') })];
    expect(rankBacklog(list).map((p) => p.entry.gameId)).toEqual(['b']);
  });

  it('agrupa por mes, luego solo año y al final sin fecha', () => {
    const list = [null, '2027-12-31', '2028-03-01', '2027-02-20', '2027-02-04'].map((d, i) => entry({ gameId: String(i), game: igdb(d) }));
    const groups = groupReleases(list);
    expect(groups.map((g) => g.label)).toEqual(['Febrero de 2027', '2027, sin fecha concreta', 'Marzo de 2028', 'Sin fecha anunciada']);
    expect(groups[0].entries.map((e) => e.gameId)).toEqual(['4', '3']);
  });

  it('textos de fecha', () => {
    expect(releaseLabel('2027-02-04')).toBe('4 de febrero de 2027');
    expect(releaseLabel('2027-12-31')).toBe('2027');
    expect(countdownLabel('2027-02-04', T)).toBe('4 feb · en 51 días');
    expect(countdownLabel('2026-12-16', T)).toBe('16 dic · mañana');
    expect(countdownLabel(null, T)).toBe('Sin fecha');
  });

  it('vuelve a consultar los pendientes y los que no habían salido al obtener la ficha', () => {
    const e = (d: string | null, fetchedAt: string) => entry({ game: igdb(d, { fetchedAt }) });
    expect(needsDateCheck(e('2027-02-04', '2026-12-01T00:00:00Z'), T)).toBe(true);
    expect(needsDateCheck(e('2026-12-10', '2026-12-01T00:00:00Z'), T)).toBe(true);
    expect(needsDateCheck(e('2026-11-10', '2026-12-01T00:00:00Z'), T)).toBe(false);
  });
});

describe('completar fichas con IGDB', () => {
  const times = { hastily: null, normally: 12, completely: null, count: 3, fetchedAt: '' };
  const full = game({ source: 'igdb', backdropUrl: 'https://x/b.jpg', description: 'd', tags: ['t'], igdbRating: 80, timeToBeat: times });

  it('detecta huecos', () => {
    expect(hasGaps(full)).toBe(false);
    expect(hasGaps({ ...full, timeToBeat: null })).toBe(true);
    expect(hasGaps({ ...full, igdbRating: null })).toBe(true);
    expect(hasGaps({ ...full, genres: [] })).toBe(true);
  });

  it('rellena solo lo que falta', () => {
    const old = { ...full, coverUrl: 'https://x/mia.jpg', genres: [], igdbRating: null, timeToBeat: null };
    const fresh = { ...full, coverUrl: 'https://x/otra.jpg', description: 'otra', genres: ['Puzzle'] };
    expect(fillGaps(old, fresh)).toEqual({ genres: ['Puzzle'], igdbRating: 80, timeToBeat: times });
    expect(fillGaps(old, { ...old })).toBeNull();
  });

  it('acceso anticipado: IGDB solo lo apunta si el juego no está en Steam', async () => {
    const { igdbToGame } = await import('../../src/catalog/igdb');
    const { normalizeGame } = await import('../../src/domain/catalogGame');
    expect(igdbToGame({ id: 1, name: 'X', game_status: { status: 'Early Access' } })?.earlyAccess).toBe(true);
    expect(igdbToGame({ id: 1, name: 'X' })?.earlyAccess).toBeUndefined();
    const sinSteam = igdb('2025-01-01', { externalIds: { igdbGameId: '1' } });
    expect(fillGaps(sinSteam, { ...sinSteam, earlyAccess: true })?.earlyAccess).toBe(true);
    const conSteam = igdb('2025-01-01', { externalIds: { igdbGameId: '1', steamAppId: '9' } });
    expect(fillGaps(conSteam, { ...conSteam, earlyAccess: true })?.earlyAccess).toBeUndefined();
    expect(normalizeGame({ ...conSteam, earlyAccess: false }, 'x').earlyAccess).toBe(false);
    expect(normalizeGame({ ...conSteam, earlyAccess: 'sí' as never }, 'x').earlyAccess).toBeUndefined();
  });

  it('acceso anticipado de muchos juegos con GetItems de Steam', async () => {
    const { parseEarlyAccess } = await import('../../src/catalog/steamStore');
    const m = parseEarlyAccess({
      store_items: [
        { appid: 1371980, success: 1, is_early_access: true },
        { appid: 1203620, success: 1 },
        { appid: 5, success: 2 },
      ],
    });
    expect([...m]).toEqual([
      ['1371980', true],
      ['1203620', false],
    ]);
  });

  it('pide fichas y tiempos juntos y los empareja por juego', async () => {
    const client = new Igdb({ clientId: 'a', clientSecret: 'b' }, { load: async () => null, save: async () => {} });
    const asked: string[] = [];
    client.query = async (endpoint: string) => {
      asked.push(endpoint);
      return endpoint === 'games' ? [{ id: 1, name: 'Uno' }, { id: 2, name: 'Dos' }] : [{ game_id: 2, normally: 36000 }];
    };
    const found = await client.records([1, 2, 3]);
    expect(asked).toEqual(['games', 'game_time_to_beats']);
    expect([...found.keys()]).toEqual([1, 2]);
    expect(found.get(1)?.timeToBeat).toBeNull();
    expect(found.get(2)?.timeToBeat?.normally).toBe(10);
  });
});
