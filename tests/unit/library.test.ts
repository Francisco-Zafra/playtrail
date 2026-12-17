import { describe, expect, it } from 'vitest';
import { countByStatus, findDuplicate, matchesFilters, parseHours, sortEntries, titleKey } from '../../src/domain/library';
import { sanitizePrefs } from '../../src/state/preferences';
import { entry } from './fixtures';

const noFilters = { query: '', genre: '', priority: '' as const, rating: '' as const };

describe('filtros', () => {
  const hk = entry({ rating: 5, status: 'completed', priority: null });
  const celeste = entry({ rating: null }, { id: 'wd-Q1', title: 'Céleste', genres: ['Plataformas'], externalIds: { wikidataId: 'Q1' } });
  const mid = entry({ rating: 3 }, { id: 'wd-Q2', title: 'Tunic', externalIds: { wikidataId: 'Q2' } });

  it('busca sin distinguir mayúsculas ni tildes', () => {
    expect(matchesFilters(celeste, { ...noFilters, query: 'CELESTE' })).toBe(true);
    expect(matchesFilters(hk, { ...noFilters, query: 'celeste' })).toBe(false);
  });

  it('«sin valorar» no es lo mismo que 3/5', () => {
    expect(matchesFilters(celeste, { ...noFilters, rating: 'none' })).toBe(true);
    expect(matchesFilters(mid, { ...noFilters, rating: 'none' })).toBe(false);
    expect(matchesFilters(mid, { ...noFilters, rating: '3' })).toBe(true);
    expect(matchesFilters(celeste, { ...noFilters, rating: '3' })).toBe(false);
  });

  it('filtra por género y prioridad', () => {
    expect(matchesFilters(celeste, { ...noFilters, genre: 'Plataformas' })).toBe(true);
    expect(matchesFilters(hk, { ...noFilters, genre: 'Plataformas' })).toBe(false);
    expect(matchesFilters(hk, { ...noFilters, priority: 'medium' })).toBe(false);
  });

  it('cuenta por estado', () => {
    const c = countByStatus([hk, celeste, mid]);
    expect(c).toMatchObject({ all: 3, completed: 1, backlog: 2, playing: 0, abandoned: 0 });
  });
});

describe('ordenación', () => {
  const a = entry({ rating: null, hoursPlayed: 10, createdAt: 3, status: 'completed' }, { id: 'wd-A', title: 'Beta', estimatedHours: 5, externalIds: {} });
  const b = entry({ rating: 4, hoursPlayed: null, createdAt: 2, status: 'completed' }, { id: 'wd-B', title: 'alfa', estimatedHours: null, externalIds: {} });
  const c = entry({ rating: 2, hoursPlayed: 50, createdAt: 1, status: 'completed' }, { id: 'wd-C', title: 'Gamma', estimatedHours: 40, externalIds: {} });
  const ids = (l: typeof a[]) => l.map((x) => x.gameId);

  it('por fecha de incorporación', () => expect(ids(sortEntries([c, a, b], 'recent'))).toEqual(['wd-A', 'wd-B', 'wd-C']));
  it('por título', () => expect(ids(sortEntries([c, a, b], 'title'))).toEqual(['wd-B', 'wd-A', 'wd-C']));
  it('por valoración, sin nota al final', () => expect(ids(sortEntries([a, c, b], 'rating'))).toEqual(['wd-B', 'wd-C', 'wd-A']));
  it('por horas jugadas', () => expect(ids(sortEntries([a, b, c], 'hours'))).toEqual(['wd-C', 'wd-A', 'wd-B']));
  it('por duración estimada (distinta de horas jugadas)', () => expect(ids(sortEntries([a, b, c], 'estimated'))).toEqual(['wd-C', 'wd-A', 'wd-B']));
});

describe('duplicados', () => {
  const hk = entry();
  it('mismo id interno', () => expect(findDuplicate([hk], hk.game)).toBe(hk));
  it('mismo Steam AppID con otro id', () =>
    expect(findDuplicate([hk], { ...hk.game, id: 'wd-Q999', externalIds: { wikidataId: 'Q999', steamAppId: '367520' } })).toBe(hk));
  it('alta manual con el mismo título', () =>
    expect(findDuplicate([hk], { ...hk.game, id: 'm-x', source: 'manual', externalIds: {}, title: 'hollow  knight' })).toBe(hk));
  it('ediciones distintas del catálogo no son duplicados', () =>
    expect(findDuplicate([hk], { ...hk.game, id: 'wd-Q5', title: 'Hollow Knight', externalIds: { wikidataId: 'Q5' } })).toBeUndefined());
});

describe('horas', () => {
  it('vacío es null y no 0', () => expect(parseHours('  ')).toBeNull());
  it('acepta coma decimal', () => expect(parseHours('12,5')).toBe(12.5));
  it('rechaza negativos y texto', () => {
    expect(parseHours('-1')).toBe('invalid');
    expect(parseHours('abc')).toBe('invalid');
  });
});

describe('preferencias', () => {
  it('descarta valores desconocidos', () => {
    const p = sanitizePrefs({ theme: 'neon' as never, sort: 'title', status: 'playing', rating: '9' as never, collapsed: { backlog: true, x: true } as never });
    expect(p.theme).toBe('system');
    expect(p.sort).toBe('title');
    expect(p.status).toBe('playing');
    expect(p.rating).toBe('');
    expect(p.collapsed).toEqual({ backlog: true });
  });
});

describe('titleKey', () => {
  it('equipara numerales romanos, apóstrofos y tildes', () => {
    expect(titleKey("Baldur's Gate III")).toBe(titleKey('Baldur’s Gate 3'));
    expect(titleKey('God of War: Ragnarök')).toBe(titleKey('God of War Ragnarok'));
    expect(titleKey('The Elder Scrolls V: Skyrim')).toBe(titleKey('The Elder Scrolls 5 Skyrim'));
  });
  it('no confunde títulos distintos', () => {
    expect(titleKey('High on Life')).not.toBe(titleKey('High On Life 2'));
    expect(titleKey('Moonlighter')).not.toBe(titleKey('Moonlighter 2: The Endless Vault'));
  });
});

describe('orden por duración', () => {
  it('más cortos primero, y sin dato al final en ambos sentidos', async () => {
    const { sortEntries } = await import('../../src/domain/library');
    const { entry } = await import('./fixtures');
    const t = (h: number | null) => ({ hastily: null, normally: h, completely: null, count: 1, fetchedAt: '' });
    const list = [entry({ gameId: 'a' }, { id: 'a', timeToBeat: t(30) }), entry({ gameId: 'b' }, { id: 'b', timeToBeat: t(null), estimatedHours: null }), entry({ gameId: 'c' }, { id: 'c', timeToBeat: t(5) })];
    expect(sortEntries(list, 'shortest').map((e) => e.gameId)).toEqual(['c', 'a', 'b']);
    expect(sortEntries(list, 'estimated').map((e) => e.gameId)).toEqual(['a', 'c', 'b']);
  });
});

describe('orden por prioridad', () => {
  it('alta, media, baja y sin prioridad; empate por más reciente; fuera del Backlog no cuenta', async () => {
    const { sortEntries } = await import('../../src/domain/library');
    const { entry } = await import('./fixtures');
    const list = [
      entry({ gameId: 'low', status: 'backlog', priority: 'low', createdAt: 5 }),
      entry({ gameId: 'none', status: 'backlog', priority: null, createdAt: 6 }),
      entry({ gameId: 'high-old', status: 'backlog', priority: 'high', createdAt: 1 }),
      entry({ gameId: 'med', status: 'backlog', priority: 'medium', createdAt: 3 }),
      entry({ gameId: 'high-new', status: 'backlog', priority: 'high', createdAt: 2 }),
    ];
    expect(sortEntries(list, 'priority').map((e) => e.gameId)).toEqual(['high-new', 'high-old', 'med', 'low', 'none']);
    const done = [entry({ gameId: 'x', status: 'completed', priority: 'high', createdAt: 1 }), entry({ gameId: 'y', status: 'completed', priority: null, createdAt: 2 })];
    expect(sortEntries(done, 'priority').map((e) => e.gameId)).toEqual(['y', 'x']);
  });
});

describe('valoración en el Backlog', () => {
  it('se ordena por la nota de IGDB; los demás estados, por la tuya', async () => {
    const { sortEntries } = await import('../../src/domain/library');
    const { entry } = await import('./fixtures');
    const backlog = [
      entry({ gameId: 'a', status: 'backlog' }, { id: 'a', igdbRating: 71 }),
      entry({ gameId: 'b', status: 'backlog' }, { id: 'b', igdbRating: null }),
      entry({ gameId: 'c', status: 'backlog' }, { id: 'c', igdbRating: 92.4 }),
    ];
    expect(sortEntries(backlog, 'rating').map((e) => e.gameId)).toEqual(['c', 'a', 'b']);
    const done = [entry({ gameId: 'x', status: 'completed', rating: 3 }, { id: 'x', igdbRating: 99 }), entry({ gameId: 'y', status: 'completed', rating: 5 }, { id: 'y', igdbRating: 10 })];
    expect(sortEntries(done, 'rating').map((e) => e.gameId)).toEqual(['y', 'x']);
  });

  it('la nota de IGDB se guarda y se lee', async () => {
    const { normalizeGame } = await import('../../src/domain/catalogGame');
    const { igdbToGame } = await import('../../src/catalog/igdb');
    const g = igdbToGame({ id: 7, name: 'X', total_rating: 83.456, total_rating_count: 120 })!;
    expect(g).toMatchObject({ igdbRating: 83.5, igdbRatingCount: 120 });
    expect(normalizeGame(JSON.parse(JSON.stringify(g)), 'x')).toMatchObject({ igdbRating: 83.5, igdbRatingCount: 120 });
    expect(normalizeGame({ title: 'Y', igdbRating: 'raro' }, 'y').igdbRating).toBeNull();
    expect('igdbRating' in normalizeGame({ title: 'Z' }, 'z')).toBe(false);
  });
});
