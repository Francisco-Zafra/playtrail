import { describe, expect, it } from 'vitest';
import { idsOf, parseStoreItem, pickPopularNew, screenshotUrls, steamManualGame } from '../../src/catalog/steamStore';

const TAGS = new Map([
  [19, 'Acción'],
  [599, 'Simulación'],
]);

// Forma real de IStoreBrowseService/GetItems (recortada).
const RAW = {
  item_type: 0,
  id: 5427110,
  success: 1,
  visible: true,
  name: 'Lost Bitcoin',
  appid: 5427110,
  type: 0,
  content_descriptorids: [5],
  tags: [{ tagid: 599, weight: 900 }, { tagid: 19, weight: 500 }, { tagid: 777, weight: 100 }],
  reviews: { summary_filtered: { review_count: 723, percent_positive: 81, review_score: 8, review_score_label: 'Muy positivas' } },
  basic_info: { short_description: 'Mina bitcoins.', developers: [{ name: 'Estudio' }] },
  assets: {
    asset_url_format: 'steam/apps/5427110/${FILENAME}?t=1',
    main_capsule: 'abc/capsule_616x353.jpg',
    small_capsule: 'abc/capsule_231x87.jpg',
    header: 'abc/header.jpg',
    library_capsule: 'abc/library_capsule.jpg',
  },
  release: { steam_release_date: 1796392713 },
  best_purchase_option: { formatted_final_price: '5,99€', formatted_original_price: '7,49€', discount_pct: 20 },
  screenshots: { all_ages_screenshots: [{ filename: 'steam/apps/5427110/x/ss_x.jpg?t=2', ordinal: 1 }] },
};

describe('tienda de Steam', () => {
  it('convierte una ficha de la API de la tienda', () => {
    const it = parseStoreItem(RAW, TAGS)!;
    expect(it.appId).toBe('5427110');
    expect(it.capsule).toBe('https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/5427110/abc/capsule_616x353.jpg?t=1');
    expect(it.cover).toContain('library_capsule.jpg');
    expect(it.tags).toEqual(['Simulación', 'Acción']);
    expect(it.reviews).toEqual({ label: 'Muy positivas', count: 723, pct: 81 });
    expect(it.price).toEqual({ final: '5,99€', original: '7,49€', discount: 20 });
    expect(it.screenshots[0].thumb).toBe('https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/5427110/x/ss_x.600x338.jpg?t=2');
    expect(it.developers).toEqual(['Estudio']);
    expect(it.adult).toBe(false);
  });

  it('sin descuento no muestra precio original; marca el contenido adulto; descarta fichas fallidas', () => {
    const it = parseStoreItem({ ...RAW, best_purchase_option: { formatted_final_price: '9,99€', formatted_original_price: '9,99€', discount_pct: 0 }, content_descriptorids: [3] }, TAGS)!;
    expect(it.price).toEqual({ final: '9,99€', original: null, discount: 0 });
    expect(it.adult).toBe(true);
    expect(parseStoreItem({ ...RAW, success: 2 }, TAGS)).toBeNull();
    expect(parseStoreItem(null, TAGS)).toBeNull();
  });

  it('novedades populares: solo los lanzados en los últimos 30 días, en orden', () => {
    const now = 2_000_000_000;
    const rows = [
      { appid: 1, release: { steam_release_date: now - 40 * 86400 } },
      { appid: 2, release: { steam_release_date: now - 2 * 86400 } },
      { appid: 3, release: {} },
      { appid: 4, release: { steam_release_date: now + 86400 } },
      { appid: 5, release: { steam_release_date: now - 10 * 86400 } },
    ];
    expect(pickPopularNew(rows, now)).toEqual([2, 5]);
    expect(pickPopularNew(rows, now, 1)).toEqual([2]);
  });

  it('ids de la portada sin repetir y sin paquetes', () => {
    expect(idsOf([{ id: 1, type: 0 }, { id: 1, type: 0 }, { id: 9, type: 1 }, { id: 2 }])).toEqual([1, 2]);
    expect(idsOf(undefined)).toEqual([]);
  });

  it('ficha manual con los datos de Steam cuando IGDB no tiene el juego', () => {
    const g = steamManualGame(parseStoreItem(RAW, TAGS)!, new Date('2026-12-07T00:00:00Z'));
    expect(g.id).toBe('m-steam5427110');
    expect(g.source).toBe('manual');
    expect(g.externalIds.steamAppId).toBe('5427110');
    expect(g.releaseDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(g.coverUrl).toContain('library_capsule');
  });

  it('miniatura de captura', () => {
    expect(screenshotUrls('a/ss_1.jpg').thumb).toMatch(/ss_1\.600x338\.jpg$/);
  });
});
