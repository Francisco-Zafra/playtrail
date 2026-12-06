import { afterEach, describe, expect, it, vi } from 'vitest';
import { Igdb, igdbToGame, isPlayableType, mergeIgdbGame, parseTimeToBeat, pickByTitle, pickSteam, type StoredToken } from '../../src/catalog/igdb';
import { CatalogService } from '../../src/catalog/service';
import { SteamGridDb, parseImages } from '../../src/catalog/steamgriddb';
import { normalizeGame } from '../../src/domain/catalogGame';
import { durationHours } from '../../src/domain/library';
import { game } from './fixtures';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const call = (f: ReturnType<typeof vi.fn>, i: number) => f.mock.calls[i] as unknown as [string | URL, RequestInit | undefined];

afterEach(() => vi.unstubAllGlobals());

function memTokens(initial: StoredToken | null = null) {
  let t = initial;
  return { load: async () => t, save: async (x: StoredToken | null) => void (t = x), peek: () => t };
}

describe('IGDB: datos', () => {
  it('convierte segundos a horas y descarta filas vacías', () => {
    const t = parseTimeToBeat([{ game_id: 1, hastily: 36000, normally: 97200, completely: 180000, count: 40 }], new Date('2026-12-06T00:00:00Z'));
    expect(t).toEqual({ hastily: 10, normally: 27, completely: 50, count: 40, fetchedAt: '2026-12-06T00:00:00.000Z' });
    expect(parseTimeToBeat([])).toBeNull();
    expect(parseTimeToBeat([{ game_id: 1 }])).toBeNull();
  });

  it('elige por título exacto y, si hay varios, por año', () => {
    const rows = [
      { id: 1, name: 'Prey', first_release_date: Date.UTC(2006, 6, 11) / 1000 },
      { id: 2, name: 'Prey', first_release_date: Date.UTC(2017, 4, 5) / 1000 },
      { id: 3, name: 'Prey: Mooncrash' },
    ];
    expect(pickByTitle(rows, { title: 'Prey', releaseDate: '2017-05-05' })).toBe(2);
    expect(pickByTitle(rows, { title: 'Prey', releaseDate: null })).toBe(1);
    expect(pickByTitle(rows, { title: 'Hollow Knight', releaseDate: null })).toBeNull();
  });

  it('reconoce Steam en external_games (campo nuevo y antiguo)', () => {
    expect(pickSteam([{ game: 5, external_game_source: 3 }, { game: 7, external_game_source: 1 }])).toBe(7);
    expect(pickSteam([{ game: 9, category: 1 }])).toBe(9);
    expect(pickSteam([{ game: 9, category: 5 }])).toBeNull();
  });

  it('la duración usa IGDB si la hay y si no RAWG', () => {
    expect(durationHours(game({ estimatedHours: 20 }))).toBe(20);
    expect(durationHours(game({ estimatedHours: 20, timeToBeat: { hastily: 9, normally: 27, completely: 50, count: 3, fetchedAt: '' } }))).toBe(27);
  });

  it('normaliza los campos nuevos al leer de disco', () => {
    const g = normalizeGame({ title: 'X', logoUrl: 'http://inseguro/x.png', timeToBeat: { normally: 12, hastily: -1 } }, 'm-1');
    expect(g.logoUrl).toBeNull();
    expect(g.timeToBeat).toMatchObject({ normally: 12, hastily: null });
    expect('timeToBeat' in normalizeGame({ title: 'Y' }, 'm-2')).toBe(false);
  });
});

describe('IGDB: cliente', () => {
  const creds = { clientId: 'cid', clientSecret: 'sec' };

  it('pide token, busca por Steam AppID y trae los tiempos', async () => {
    const fetch = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.startsWith('https://id.twitch.tv')) return json({ access_token: 'tok', expires_in: 5000000, token_type: 'bearer' });
      if (u.endsWith('/external_games')) return json([{ game: 42, external_game_source: 1 }]);
      if (u.endsWith('/game_time_to_beats')) return json([{ game_id: 42, normally: 7200 }]);
      return json([], 404);
    });
    vi.stubGlobal('fetch', fetch);
    const tokens = memTokens();
    const igdb = new Igdb(creds, tokens);
    const r = await igdb.lookup(game());
    expect(r).toMatchObject({ igdbGameId: '42', timeToBeat: { normally: 2 } });

    const tokenUrl = new URL(String(call(fetch, 0)[0]));
    expect(tokenUrl.searchParams.get('grant_type')).toBe('client_credentials');
    expect(call(fetch, 0)[1]?.method).toBe('POST');
    const [, init] = call(fetch, 1);
    expect(init?.headers).toMatchObject({ 'Client-ID': 'cid', Authorization: 'Bearer tok' });
    expect(String(init?.body)).toBe('fields game,external_game_source,category; where uid = "367520"; limit 20;');
    expect(tokens.peek()?.token).toBe('tok');
  });

  it('reutiliza el token guardado y lo renueva si IGDB lo rechaza', async () => {
    let tokenCalls = 0;
    const fetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      if (u.startsWith('https://id.twitch.tv')) return json({ access_token: `new${++tokenCalls}`, expires_in: 5000000 });
      const auth = (init?.headers as Record<string, string>).Authorization;
      if (auth === 'Bearer old') return json({ message: 'Authorization Failure' }, 401);
      return json([{ game_id: 1, normally: 3600 }]);
    });
    vi.stubGlobal('fetch', fetch);
    const tokens = memTokens({ token: 'old', expiresAt: Date.now() + 30 * 86_400_000 });
    const t = await new Igdb(creds, tokens).timeToBeat(1);
    expect(t?.normally).toBe(1);
    expect(tokenCalls).toBe(1);
    expect(tokens.peek()?.token).toBe('new1');
  });

  it('credenciales malas: error claro', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ status: 400, message: 'invalid client secret' }, 400)));
    await expect(new Igdb(creds, memTokens()).test()).rejects.toMatchObject({ kind: 'credentials' });
  });

  it('escapa las comillas del título en la búsqueda', async () => {
    const fetch = vi.fn(async (url: string | URL) =>
      String(url).startsWith('https://id.twitch.tv') ? json({ access_token: 't', expires_in: 5000000 }) : json([{ id: 3, name: 'Say "Hi"' }]),
    );
    vi.stubGlobal('fetch', fetch);
    const id = await new Igdb(creds, memTokens()).findGameId(game({ title: 'Say "Hi"', externalIds: {} }));
    expect(id).toBe(3);
    expect(String(call(fetch, 1)[1]?.body)).toContain('search "Say \\"Hi\\""');
  });
});

describe('SteamGridDB', () => {
  it('lee imágenes ignorando las que no son https', () => {
    const imgs = parseImages([
      { id: 1, url: 'https://cdn2.steamgriddb.com/grid/a.png', thumb: 'https://cdn2.steamgriddb.com/thumb/a.png', width: 600, height: 900, style: 'alternate', score: 3 },
      { id: 2, url: 'http://x/y.png' },
      { id: 3, url: 'https://cdn2.steamgriddb.com/logo/b.png', style: ['official'] },
    ]);
    expect(imgs.map((i) => i.id)).toEqual([1, 3]);
    expect(imgs[1]).toMatchObject({ style: 'official', thumb: 'https://cdn2.steamgriddb.com/logo/b.png' });
  });

  it('encuentra el juego por Steam AppID y pide logos con la clave', async () => {
    const fetch = vi.fn(async (url: string | URL) => {
      const u = new URL(String(url));
      if (u.pathname === '/api/v2/games/steam/367520') return json({ success: true, data: { id: 77, name: 'Hollow Knight', verified: true } });
      if (u.pathname === '/api/v2/logos/game/77') return json({ success: true, data: [{ id: 9, url: 'https://cdn2.steamgriddb.com/logo/x.png' }] });
      return json({ success: false, errors: ['?'] }, 404);
    });
    vi.stubGlobal('fetch', fetch);
    const sg = new SteamGridDb('key1');
    const hit = await sg.match(game());
    expect(hit?.id).toBe(77);
    const logos = await sg.images('logos', 77);
    expect(logos[0].id).toBe(9);
    expect(call(fetch, 0)[1]?.headers).toMatchObject({ Authorization: 'Bearer key1' });
    expect(new URL(String(call(fetch, 1)[0])).searchParams.get('nsfw')).toBe('false');
  });

  it('sin AppID solo acepta una coincidencia exacta de título', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ success: true, data: [{ id: 1, name: 'Celeste' }, { id: 2, name: 'Celeste Classic' }] })),
    );
    const sg = new SteamGridDb('k');
    expect((await sg.match(game({ title: 'Celeste', externalIds: {} })))?.id).toBe(1);
    expect(await sg.match(game({ title: 'Celest', externalIds: {} }))).toBeNull();
  });

  it('clave rechazada', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ success: false }, 401)));
    await expect(new SteamGridDb('mala').test()).rejects.toMatchObject({ kind: 'key' });
  });
});

describe('IGDB como catálogo', () => {
  const row = {
    id: 14593,
    name: 'Hollow Knight',
    slug: 'hollow-knight',
    summary: 'Forge your own path.',
    first_release_date: Date.UTC(2017, 1, 24) / 1000,
    cover: { id: 1, image_id: 'co1rgi' },
    artworks: [{ id: 2, image_id: 'ar5x' }],
    genres: [{ id: 8, name: 'Platform' }, { id: 31, name: 'Adventure' }],
    themes: [{ id: 1, name: 'Action' }],
    game_modes: [{ id: 1, name: 'Single player' }],
    platforms: [{ id: 6, name: 'PC (Microsoft Windows)' }],
    involved_companies: [
      { developer: true, company: { name: 'Team Cherry' } },
      { developer: false, company: { name: 'Fangamer' } },
    ],
    external_games: [{ uid: 'abc', external_game_source: 5 }, { uid: '367520', external_game_source: 1 }],
    game_type: { type: 'Main Game' },
  };

  it('convierte un juego de IGDB en ficha', () => {
    const g = igdbToGame(row, '2026-12-06T00:00:00.000Z')!;
    expect(g).toMatchObject({
      id: 'igdb-14593',
      title: 'Hollow Knight',
      coverUrl: 'https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co1rgi.jpg',
      backdropUrl: 'https://images.igdb.com/igdb/image/upload/t_screenshot_big/ar5x.jpg',
      genres: ['Platform', 'Adventure'],
      tags: ['Action', 'Single player'],
      developers: ['Team Cherry'],
      description: 'Forge your own path.',
      releaseDate: '2017-02-24',
      platforms: ['PC (Microsoft Windows)'],
      externalIds: { igdbGameId: '14593', igdbId: 'hollow-knight', steamAppId: '367520' },
      source: 'igdb',
    });
    expect(igdbToGame({ id: 1 })).toBeNull();
  });

  it('oculta DLC, packs y similares', () => {
    expect(isPlayableType({ game_type: { type: 'Main Game' } })).toBe(true);
    expect(isPlayableType({ game_type: { type: 'Remaster' } })).toBe(true);
    expect(isPlayableType({})).toBe(true);
    expect(isPlayableType({ game_type: { type: 'DLC' } })).toBe(false);
    expect(isPlayableType({ game_type: { type: 'Bundle' } })).toBe(false);
  });

  it('al pasar a IGDB conserva carátula, logo, id y playtime de RAWG', () => {
    const old = game({ id: 'rawg-9767', coverUrl: 'https://cdn2.steamgriddb.com/grid/x.png', logoUrl: 'https://cdn2.steamgriddb.com/logo/y.png', estimatedHours: 26, externalIds: { rawgId: '9767', steamAppId: '367520' }, source: 'rawg' });
    const m = mergeIgdbGame(old, { ...igdbToGame(row)!, timeToBeat: null });
    expect(m).toMatchObject({ id: 'rawg-9767', coverUrl: old.coverUrl, logoUrl: old.logoUrl, estimatedHours: 26, source: 'igdb', developers: ['Team Cherry'], timeToBeat: null });
    expect(m.externalIds).toEqual({ rawgId: '9767', steamAppId: '367520', igdbGameId: '14593', igdbId: 'hollow-knight' });
  });

  const tokenOr = (body: (u: string, init?: RequestInit) => Response) =>
    vi.fn(async (url: string | URL, init?: RequestInit) =>
      String(url).startsWith('https://id.twitch.tv') ? json({ access_token: 't', expires_in: 5000000 }) : body(String(url), init),
    );

  it('busca en IGDB sin ediciones y filtra DLC', async () => {
    const fetch = tokenOr(() => json([row, { id: 2, name: 'Hollow Knight: Hidden Dreams', game_type: { type: 'DLC' } }]));
    vi.stubGlobal('fetch', fetch);
    const svc = new CatalogService(null, new Igdb({ clientId: 'c', clientSecret: 's' }, memTokens()));
    const out = await svc.search('hollow');
    expect(out.provider.id).toBe('igdb');
    expect(out.games.map((g) => g.id)).toEqual(['igdb-14593']);
    const body = String(call(fetch, 1)[1]?.body);
    expect(body).toMatch(/^search "hollow"; fields .*cover\.image_id.*; where version_parent = null; limit 25;$/);
  });

  it('si IGDB falla, busca en RAWG y avisa', async () => {
    vi.stubGlobal(
      'fetch',
      tokenOr((u) => (u.includes('api.igdb.com') ? json({}, 500) : json({ results: [{ id: 9767, name: 'Hollow Knight' }] }))),
    );
    const svc = new CatalogService('k', new Igdb({ clientId: 'c', clientSecret: 's' }, memTokens()));
    const out = await svc.search('hollow');
    expect(out.provider.id).toBe('rawg');
    expect(out.notice).toMatch(/No se pudo usar IGDB .* Resultados de RAWG/);
  });

  it('si IGDB no encuentra nada, prueba con RAWG sin aviso', async () => {
    vi.stubGlobal('fetch', tokenOr((u) => (u.includes('api.igdb.com') ? json([]) : json({ results: [{ id: 1, name: 'Rarísimo' }] }))));
    const out = await new CatalogService('k', new Igdb({ clientId: 'c', clientSecret: 's' }, memTokens())).search('rarisimo');
    expect(out.provider.id).toBe('rawg');
    expect(out.notice).toBeUndefined();
  });
});
