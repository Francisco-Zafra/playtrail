import { describe, expect, it } from 'vitest';
import { fetchCandidates } from '../../src/catalog/discovery';
import { excludedIds, parseDiscovery, serializeDiscovery } from '../../src/data/discoveryFile';
import {
  DEFAULT_FILTERS,
  NO_FILTERS,
  entrySignal,
  libraryProfile,
  rankBacklog,
  rankCandidates,
  seedEntries,
  type Candidate,
} from '../../src/domain/recommend';
import { steamLabel } from '../../src/domain/steam';
import type { CatalogGame, LibraryEntry } from '../../src/domain/types';
import { entry, game } from './fixtures';

const lib = (id: string, over: Partial<LibraryEntry>, g: Partial<CatalogGame>) =>
  entry(over, { id, title: id, externalIds: {}, source: 'igdb', ...g });

const cand = (id: string, g: Partial<CatalogGame>, over: Partial<Candidate> = {}): Candidate => ({
  game: game({ id, title: id, externalIds: { igdbGameId: id.replace('igdb-', '') }, source: 'igdb', releaseDate: '2020-01-01', ...g }),
  igdbRating: 80,
  ratingCount: 50,
  similarTo: [],
  ...over,
});

const library = [
  lib('igdb-1', { status: 'completed', rating: 5 }, { genres: ['Roguelike', 'Action'], developers: ['Supergiant'], externalIds: { igdbGameId: '1' } }),
  lib('igdb-2', { status: 'completed', rating: 4 }, { genres: ['Roguelike', 'Platform'], developers: ['Motion Twin'], externalIds: { igdbGameId: '2' } }),
  lib('igdb-3', { status: 'abandoned', rating: 1 }, { genres: ['Sport'], developers: ['EA'], externalIds: { igdbGameId: '3' } }),
  lib('igdb-4', { status: 'backlog', rating: null, priority: 'high' }, { genres: ['Puzzle'], externalIds: { igdbGameId: '4' } }),
];

describe('señales', () => {
  it('manda la nota y un 3 es neutro', () => {
    expect(entrySignal({ rating: 5, status: 'completed' })).toBe(2);
    expect(entrySignal({ rating: 3, status: 'completed' })).toBe(0);
  });
  it('abandonar no anula una buena nota, pero resta con nota baja o sin nota', () => {
    expect(entrySignal({ rating: 5, status: 'abandoned' })).toBe(2);
    expect(entrySignal({ rating: 3, status: 'abandoned' })).toBeLessThan(0);
    expect(entrySignal({ rating: null, status: 'abandoned' })).toBeLessThan(0);
  });
  it('sin nota, el estado da una señal débil', () => {
    expect(entrySignal({ rating: null, status: 'completed' })).toBeGreaterThan(0);
    expect(entrySignal({ rating: null, status: 'completed' })).toBeLessThan(1);
  });
});

describe('cola de recomendaciones', () => {
  const profile = libraryProfile(library);

  it('prefiere lo que encaja con tus gustos y evita lo que no', () => {
    const pool = [cand('igdb-10', { genres: ['Sport'], developers: ['EA'] }), cand('igdb-11', { genres: ['Roguelike'], developers: ['X'] })];
    const q = rankCandidates(pool, library, { profile, filters: NO_FILTERS, exclude: new Set() });
    expect(q.map((r) => r.candidate.game.id)).toEqual(['igdb-11', 'igdb-10']);
  });

  it('explica el parecido con tus juegos, sin porcentajes', () => {
    const pool = [cand('igdb-12', { genres: ['Roguelike'] }, { similarTo: ['igdb-1', 'igdb-2'] })];
    const [r] = rankCandidates(pool, library, { profile, filters: NO_FILTERS, exclude: new Set() });
    expect(r.reasons[0].parts.join('')).toBe('Parecido a igdb-1 (5★) y igdb-2 (4★)');
    expect(r.reasons.flatMap((x) => x.parts).join(' ')).not.toMatch(/%/);
  });

  it('quita lo que ya tienes, lo descartado y lo filtrado', () => {
    const pool = [
      cand('igdb-1', { genres: ['Roguelike'] }),
      cand('igdb-20', { genres: ['Roguelike'] }),
      cand('igdb-21', { genres: ['Roguelike'], releaseDate: '2005-05-05' }),
      cand('igdb-22', { genres: ['Horror'] }),
      cand('igdb-23', { genres: ['Roguelike'] }),
    ];
    const q = rankCandidates(pool, library, {
      profile,
      filters: { yearFrom: 2010, yearTo: null, excludedGenres: ['Horror'], minReviews: 0 },
      exclude: new Set(['igdb-23']),
    });
    expect(q.map((r) => r.candidate.game.id)).toEqual(['igdb-20']);
  });

  it('no encadena muchos del mismo género', () => {
    const pool = [
      ...[30, 31, 32, 33].map((n) => cand(`igdb-${n}`, { genres: ['Roguelike'] }, { similarTo: ['igdb-1'] })),
      cand('igdb-40', { genres: ['Platform'] }),
    ];
    const q = rankCandidates(pool, library, { profile, filters: NO_FILTERS, exclude: new Set() });
    const firstFour = q.slice(0, 4).map((r) => r.candidate.game.genres[0]);
    expect(firstFour).toContain('Platform');
  });
});

describe('qué juego ahora', () => {
  it('ordena el backlog por gustos y prioridad, con motivo', () => {
    const entries = [
      ...library,
      lib('igdb-5', { status: 'backlog', priority: 'low' }, { genres: ['Sport'], developers: ['EA'] }),
      lib('igdb-6', { status: 'backlog', priority: 'medium' }, { genres: ['Roguelike', 'Action'], developers: ['Supergiant'], timeToBeat: { hastily: null, normally: 8, completely: null, count: 3, fetchedAt: '' } }),
    ];
    const picks = rankBacklog(entries);
    expect(picks.map((p) => p.entry.gameId)[0]).toBe('igdb-6');
    expect(picks.at(-1)!.entry.gameId).toBe('igdb-5');
    const why = picks[0].reasons.map((r) => r.parts.join('')).join(' | ');
    expect(why).toContain('Prioridad media');
    expect(why).toContain('Se parece a igdb-1 (5★)');
    expect(why).toContain('Corto');
  });
});

describe('búsqueda de candidatos en IGDB', () => {
  it('junta parecidos y búsquedas por género, sin lo que ya tienes', async () => {
    const bodies: string[] = [];
    const row = (id: number, extra: object = {}) => ({
      id,
      name: `Juego ${id}`,
      first_release_date: 1_600_000_000,
      genres: [{ name: 'Roguelike' }],
      total_rating: 88,
      total_rating_count: 120,
      ...extra,
    });
    const igdb = {
      async query(_ep: string, body: string) {
        bodies.push(body);
        if (body.startsWith('fields similar_games'))
          return [
            { id: 1, similar_games: [2, 50, 51], genres: [{ id: 33, name: 'Roguelike' }], themes: [] },
            { id: 2, similar_games: [50], genres: [{ id: 33, name: 'Roguelike' }], themes: [] },
          ];
        if (body.includes('where id = (50,51)')) return [row(50), row(51, { game_type: { type: 'DLC' } })];
        if (body.includes('genres = (33)')) return [row(60), row(50)];
        return [];
      },
    };
    const found = await fetchCandidates(igdb, library, { filters: { ...NO_FILTERS, yearFrom: 2015 }, skipIgdbIds: new Set([1, 2, 3, 4]), now: new Date('2026-12-06') });
    const byId = new Map(found.map((c) => [c.game.id, c]));
    expect([...byId.keys()].sort()).toEqual(['igdb-50', 'igdb-60']);
    expect(byId.get('igdb-50')!.similarTo.sort()).toEqual(['igdb-1', 'igdb-2']);
    expect(byId.get('igdb-50')!.igdbRating).toBe(88);
    const genreQuery = bodies.find((b) => b.includes('genres = (33)'))!;
    expect(genreQuery).toContain(`first_release_date >= ${Date.UTC(2015, 0, 1) / 1000}`);
    expect(genreQuery).toContain('id != (1,2,3,4)');
  });

  it('las semillas son los juegos que te gustaron con id de IGDB', () => {
    expect(seedEntries(library).map((e) => e.gameId)).toEqual(['igdb-1', 'igdb-2']);
  });
});

describe('discovery.json', () => {
  it('se guarda y se lee igual, y tolera basura', () => {
    const data = {
      history: { 'igdb-9': { action: 'dismissed' as const, at: 1, title: 'X', game: game({ id: 'igdb-9' }) } },
      filters: { yearFrom: 2010, yearTo: null, excludedGenres: ['Sport'], minReviews: 2000 },
      pool: { fetchedAt: 5, page: 1, yearKey: '2010-', candidates: [cand('igdb-50', {})] },
    };
    data.pool.candidates[0].steam = { total: 900, positive: 850, fetchedAt: 'x' };
    const back = parseDiscovery(serializeDiscovery(data));
    expect(back.pool?.candidates[0].steam?.total).toBe(900);
    expect(back.filters).toEqual(data.filters);
    expect(back.history['igdb-9'].game?.id).toBe('igdb-9');
    expect(back.pool?.candidates[0].game.id).toBe('igdb-50');
    expect(parseDiscovery('{"history":{"a":{"action":"raro","at":1}},"filters":7}')).toEqual({ history: {}, filters: DEFAULT_FILTERS, pool: null });
  });

  it('los saltados vuelven a salir pasados unos días; los descartados no', () => {
    const now = Date.parse('2026-12-10');
    const history = {
      a: { action: 'dismissed' as const, at: 0, title: 'a' },
      b: { action: 'skipped' as const, at: now - 86_400_000, title: 'b' },
      c: { action: 'skipped' as const, at: now - 10 * 86_400_000, title: 'c' },
      d: { action: 'saved' as const, at: now, title: 'd' },
    };
    expect([...excludedIds(history, now)].sort()).toEqual(['a', 'b']);
  });
});

describe('popularidad y Steam', () => {
  const profile = libraryProfile(library);
  const steamed = (id: string, total: number, positive: number) =>
    cand(id, { genres: ['Roguelike'], externalIds: { igdbGameId: id.slice(5), steamAppId: id.slice(5) } }, { steam: { total, positive, fetchedAt: '' } });

  it('oculta los juegos con pocas reseñas en Steam', () => {
    const pool = [steamed('igdb-70', 5, 5), steamed('igdb-71', 3000, 2700)];
    const q = rankCandidates(pool, library, { profile, filters: { ...NO_FILTERS, minReviews: 500 }, exclude: new Set() });
    expect(q.map((r) => r.candidate.game.id)).toEqual(['igdb-71']);
  });

  it('sin Steam se usan los votos de IGDB; sin consultar aún, pasa de momento', () => {
    const noSteam = (id: string, n: number) => cand(id, { genres: ['Roguelike'] }, { steam: null, ratingCount: n });
    const pending = cand('igdb-80', { genres: ['Roguelike'], externalIds: { igdbGameId: '80', steamAppId: '80' } }, { ratingCount: 0 });
    const q = rankCandidates([noSteam('igdb-81', 3), noSteam('igdb-82', 40), pending], library, { profile, filters: { ...NO_FILTERS, minReviews: 500 }, exclude: new Set() });
    expect(q.map((r) => r.candidate.game.id).sort()).toEqual(['igdb-80', 'igdb-82']);
  });

  it('las reseñas de Steam pesan en el orden y salen como motivo', () => {
    const pool = [steamed('igdb-90', 20000, 19400), steamed('igdb-91', 20000, 11000)];
    const q = rankCandidates(pool, library, { profile, filters: NO_FILTERS, exclude: new Set() });
    expect(q[0].candidate.game.id).toBe('igdb-90');
    expect(q[0].reasons.map((r) => r.parts.join('')).join(' | ')).toContain('«Extremadamente positivas» en Steam (97 % de 20.000)');
  });

  it('etiquetas con los cortes de Steam', () => {
    expect(steamLabel({ total: 5, positive: 5, fetchedAt: '' })).toBeNull();
    expect(steamLabel({ total: 1000, positive: 960, fetchedAt: '' })).toBe('Extremadamente positivas');
    expect(steamLabel({ total: 30, positive: 28, fetchedAt: '' })).toBe('Positivas');
    expect(steamLabel({ total: 1000, positive: 750, fetchedAt: '' })).toBe('Mayormente positivas');
    expect(steamLabel({ total: 1000, positive: 500, fetchedAt: '' })).toBe('Variadas');
  });
});

describe('lectura de reseñas', () => {
  it('entiende el resumen de Steam y el de SteamSpy', async () => {
    const { parseSteamReviews, parseSteamSpy } = await import('../../src/catalog/steamReviews');
    expect(parseSteamReviews({ success: 1, query_summary: { total_reviews: 100, total_positive: 90 } })?.positive).toBe(90);
    expect(parseSteamReviews('<html>')).toBeNull();
    expect(parseSteamSpy({ name: 'Portal 2', positive: 388751, negative: 5015 })?.total).toBe(393766);
    expect(parseSteamSpy({ name: '', positive: 0, negative: 0 })).toBeNull();
  });
});
