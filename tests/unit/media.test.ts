import { describe, expect, it } from 'vitest';
import { parseIgdbMedia, parseSteamInfo, parseSteamMedia, steamHtmlToText } from '../../src/catalog/media';

describe('tráileres y capturas', () => {
  it('lee los de Steam: tráileres destacados primero y luego capturas', () => {
    const body = {
      '360740': {
        success: true,
        data: {
          movies: [
            { id: 1, name: 'Teaser', thumbnail: 'https://x/t1.jpg', hls_h264: 'https://v/1.m3u8', highlight: false },
            { id: 2, name: 'Gameplay Trailer', thumbnail: 'https://x/t2.jpg', hls_h264: 'https://v/2.m3u8', dash_h264: 'https://v/2.mpd', highlight: true },
            { id: 3, name: 'Sin vídeo', thumbnail: 'https://x/t3.jpg' },
          ],
          screenshots: [{ id: 0, path_thumbnail: 'https://x/s.600x338.jpg', path_full: 'https://x/s.1920x1080.jpg' }],
        },
      },
    };
    const items = parseSteamMedia(body, '360740');
    expect(items.map((i) => i.kind)).toEqual(['video', 'video', 'image']);
    expect(items[0]).toMatchObject({ name: 'Gameplay Trailer', hls: 'https://v/2.m3u8' });
    expect(parseSteamMedia({ '1': { success: false } }, '1')).toEqual([]);
  });

  it('lee los de IGDB: YouTube como enlace y capturas', () => {
    const items = parseIgdbMedia([{ videos: [{ video_id: 'dQw4w9WgXcQ', name: 'Trailer' }], screenshots: [{ image_id: 'abc123' }] }]);
    expect(items[0]).toMatchObject({ kind: 'youtube', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
    expect(items[1]).toMatchObject({ kind: 'image', full: 'https://images.igdb.com/igdb/image/upload/t_1080p/abc123.jpg' });
  });
});

describe('ficha de Steam', () => {
  it('detecta el acceso anticipado (género 70) y pasa los textos a texto plano', () => {
    const body = {
      '2868840': {
        success: true,
        data: {
          genres: [{ id: '23', description: 'Indie' }, { id: '70', description: 'Acceso anticipado' }],
          short_description: 'El emblemático roguelike &amp; más &quot;mazos&quot;',
          about_the_game: '<h2 class="bb_tag">LA TORRE HA DESPERTADO</h2><p>¡Vuelve!<br>Otra línea</p><ul><li>Uno</li><li>Dos</li></ul><img src="x.jpg">',
        },
      },
    };
    const info = parseSteamInfo(body, '2868840')!;
    expect(info.earlyAccess).toBe(true);
    expect(info.lead).toBe('El emblemático roguelike & más "mazos"');
    expect(info.about).toBe('LA TORRE HA DESPERTADO\n¡Vuelve!\nOtra línea\n\n• Uno\n• Dos');
    expect(parseSteamInfo({ '1': { success: true, data: { genres: [{ id: '1' }] } } }, '1')?.earlyAccess).toBe(false);
  });

  it('recorta textos largos', () => {
    expect(steamHtmlToText('a'.repeat(50), 10)).toBe('aaaaaaaaa…');
    expect(steamHtmlToText('  ')).toBeNull();
  });
});
