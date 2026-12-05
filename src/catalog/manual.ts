import type { CatalogGame } from '../domain/types';

/** Alta manual: solo título y, opcionalmente, año, géneros y duración estimada. No inventa nada más. */
export function makeManualGame(input: { title: string; year?: string; genres?: string[]; estimatedHours?: number | null }): CatalogGame {
  const uuid = crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  const year = input.year && /^\d{4}$/.test(input.year) ? input.year : null;
  return {
    id: `m-${uuid}`,
    title: input.title.trim().slice(0, 300),
    coverUrl: null,
    backdropUrl: null,
    genres: (input.genres ?? []).map((g) => g.trim()).filter(Boolean).slice(0, 30),
    tags: [],
    developers: [],
    description: null,
    releaseDate: year,
    estimatedHours: input.estimatedHours ?? null,
    platforms: [],
    externalIds: {},
    source: 'manual',
    fetchedAt: new Date().toISOString(),
  };
}
