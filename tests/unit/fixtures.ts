import type { CatalogGame, LibraryEntry } from '../../src/domain/types';

export function game(over: Partial<CatalogGame> = {}): CatalogGame {
  return {
    id: 'wd-Q29300592',
    title: 'Hollow Knight',
    coverUrl: 'https://shared.steamstatic.com/store_item_assets/steam/apps/367520/library_600x900.jpg',
    backdropUrl: null,
    genres: ['Metroidvania'],
    tags: [],
    developers: ['Team Cherry'],
    description: null,
    releaseDate: '2017-02-24',
    estimatedHours: null,
    platforms: ['Microsoft Windows'],
    externalIds: { wikidataId: 'Q29300592', steamAppId: '367520' },
    source: 'wikidata',
    fetchedAt: '2026-12-05T10:00:00.000Z',
    ...over,
  };
}

export function entry(over: Partial<LibraryEntry> = {}, g: Partial<CatalogGame> = {}): LibraryEntry {
  const gm = game(g);
  return {
    gameId: gm.id,
    status: 'backlog',
    rating: null,
    hoursPlayed: null,
    priority: 'medium',
    createdAt: Date.parse('2026-12-01T10:00:00Z'),
    updatedAt: Date.parse('2026-12-01T10:00:00Z'),
    game: gm,
    ...over,
  };
}
