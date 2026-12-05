import { afterEach, describe, expect, it, vi } from 'vitest';
import { RawgCatalog, RawgError, rawgResized, rawgToGame, steamAppIdFromUrl } from '../../src/catalog/rawg';
import { CatalogService } from '../../src/catalog/service';
import { normalizeGame } from '../../src/domain/catalogGame';

const hk = {
  id: 9767,
  slug: 'hollow-knight',
  name: 'Hollow Knight',
  released: '2017-02-24',
  background_image: 'https://media.rawg.io/media/games/4cf/4cfc6b7f1850590a4634b08bfab308ab.jpg',
  playtime: 22,
  genres: [{ name: 'Action' }, { name: 'Platformer' }],
  tags: [{ name: 'Metroidvania', language: 'eng' }, { name: 'Метроидвания', language: 'rus' }],
  platforms: [{ platform: { name: 'PC' } }, { platform: { name: 'Nintendo Switch' } }],
};

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

afterEach(() => vi.unstubAllGlobals());

describe('rawgToGame', () => {
  it('mapea los campos y descarta etiquetas en ruso', () => {
    const g = rawgToGame(hk, '2026-01-01T00:00:00.000Z');
    expect(g).toMatchObject({
      id: 'rawg-9767',
      title: 'Hollow Knight',
      coverUrl: null,
      backdropUrl: hk.background_image,
      genres: ['Action', 'Platformer'],
      tags: ['Metroidvania'],
      platforms: ['PC', 'Nintendo Switch'],
      releaseDate: '2017-02-24',
      estimatedHours: 22,
      externalIds: { rawgId: '9767', rawgSlug: 'hollow-knight' },
      source: 'rawg',
    });
    // El resultado ya es un juego normalizado.
    expect(normalizeGame({ ...g }, g.id)).toEqual(g);
  });

  it('tolera datos ausentes o raros', () => {
    const g = rawgToGame({ id: 1, released: '2030', tba: true, background_image: 'http://inseguro', playtime: 0, platforms: null });
    expect(g.title).toBe('RAWG 1');
    expect(g.releaseDate).toBeNull();
    expect(g.backdropUrl).toBeNull();
    expect(g.estimatedHours).toBeNull();
    expect(g.platforms).toEqual([]);
  });
});

describe('utilidades', () => {
  it('extrae el AppID de Steam', () => {
    expect(steamAppIdFromUrl('https://store.steampowered.com/app/367520/Hollow_Knight/')).toBe('367520');
    expect(steamAppIdFromUrl('https://www.gog.com/game/hollow_knight')).toBeNull();
  });
  it('redimensiona imágenes de RAWG', () => {
    expect(rawgResized(hk.background_image)).toBe('https://media.rawg.io/media/resize/640/-/games/4cf/4cfc6b7f1850590a4634b08bfab308ab.jpg');
    expect(rawgResized('https://otro.cdn/x.jpg')).toBeNull();
  });
});

describe('RawgCatalog', () => {
  it('busca con la clave y cachea la respuesta', async () => {
    const fetch = vi.fn(async () => json({ results: [hk] }));
    vi.stubGlobal('fetch', fetch);
    const c = new RawgCatalog('k123');
    expect((await c.search('hollow'))[0].id).toBe('rawg-9767');
    await c.search('hollow');
    expect(fetch).toHaveBeenCalledTimes(1);
    const url = new URL(String((fetch.mock.calls[0] as unknown[])[0]));
    expect(url.pathname).toBe('/api/games');
    expect(url.searchParams.get('search')).toBe('hollow');
    expect(url.searchParams.get('key')).toBe('k123');
  });

  it('completa la ficha con la carátula de Steam', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (u: URL) =>
        u.pathname.endsWith('/stores')
          ? json({ results: [{ store_id: 5, url: 'https://www.gog.com/x' }, { store_id: 1, url: 'https://store.steampowered.com/app/367520/' }] })
          : json({ ...hk, description_raw: 'Forge your own path.', developers: [{ name: 'Team Cherry' }] }),
      ),
    );
    const c = new RawgCatalog('k');
    const g = await c.details(rawgToGame(hk));
    expect(g.developers).toEqual(['Team Cherry']);
    expect(g.description).toBe('Forge your own path.');
    expect(g.externalIds.steamAppId).toBe('367520');
    expect(g.coverUrl).toContain('/apps/367520/library_600x900.jpg');
  });

  it('distingue clave rechazada y límite de consultas', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: 'x' }, 401)));
    await expect(new RawgCatalog('mala').search('a b')).rejects.toMatchObject({ kind: 'key' });
    vi.stubGlobal('fetch', vi.fn(async () => json({}, 429, { 'retry-after': '0' })));
    vi.useFakeTimers();
    const p = new RawgCatalog('k').search('a b');
    const assertion = expect(p).rejects.toMatchObject({ kind: 'rate' });
    await vi.runAllTimersAsync();
    await assertion;
    vi.useRealTimers();
  });

  it('un fallo de red (p. ej. CORS en un 401) es un RawgError de red', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    const e = await new RawgCatalog('k').search('a b').catch((x) => x);
    expect(e).toBeInstanceOf(RawgError);
    expect(e.kind).toBe('network');
  });
});

describe('CatalogService', () => {
  it('sin clave usa Wikidata', () => {
    expect(new CatalogService(null).primary.id).toBe('wikidata');
    expect(new CatalogService('k').primary.id).toBe('rawg');
  });

  it('si RAWG falla recurre a Wikidata con aviso', async () => {
    const s = new CatalogService('k');
    vi.spyOn(s.rawg!, 'search').mockRejectedValue(new RawgError('key', 'la clave de RAWG no es válida'));
    vi.spyOn(s.wikidata, 'search').mockResolvedValue([]);
    const out = await s.search('celeste');
    expect(out.provider.id).toBe('wikidata');
    expect(out.notice).toMatch(/RAWG/);
    expect(out.noticeIsKey).toBe(true);
  });

  it('si falla la ficha se queda con el resultado de búsqueda', async () => {
    const s = new CatalogService('k');
    vi.spyOn(s.rawg!, 'details').mockRejectedValue(new RawgError('http', 'x'));
    const g = rawgToGame(hk);
    expect(await s.details(g)).toBe(g);
  });
});
