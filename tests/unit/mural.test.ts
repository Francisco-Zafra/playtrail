import { describe, expect, it } from 'vitest';
import { BOX, FORMATS, biggestFirst, layoutPoster, logoSize, seededShuffle, weightByQuantile, weightByRating } from '../../src/domain/mural';

describe('mural', () => {
  it('coloca las piezas dentro de la zona útil y sin solapes', () => {
    for (const format of ['wide', 'square', 'tall'] as const) {
      const pieces = Array.from({ length: 52 }, (_, i) => (i % 3 ? logoSize(1 + (i % 4), 92) : { w: 72, h: 72 }));
      const { placed } = layoutPoster(pieces, format);
      const F = FORMATS[format];
      for (const p of placed) {
        expect(p.x).toBeGreaterThanOrEqual(BOX.left - 1e-6);
        expect(p.y).toBeGreaterThanOrEqual(BOX.top - 1e-6);
        expect(p.x + p.w).toBeLessThanOrEqual(F.w - BOX.right + 1e-6);
        expect(p.y + p.h).toBeLessThanOrEqual(F.h - BOX.bottom + 1e-6);
      }
      for (let i = 0; i < placed.length; i++)
        for (let j = i + 1; j < placed.length; j++) {
          const a = placed[i], b = placed[j];
          const apart = a.x + a.w <= b.x + 1e-6 || b.x + b.w <= a.x + 1e-6 || a.y + a.h <= b.y + 1e-6 || b.y + b.h <= a.y + 1e-6;
          expect(apart).toBe(true);
        }
    }
  });

  it('pocos juegos no se amplían en exceso', () => {
    expect(layoutPoster([{ w: 100, h: 50 }], 'wide').scale).toBe(1.5);
  });

  it('los mayores van primero (al centro de la espiral)', () => {
    const items = [...'abcdefg'].map((id, i) => ({ id, weight: i === 3 ? ('xl' as const) : ('s' as const) }));
    expect(biggestFirst(items, 1)[0].weight).toBe('xl');
  });

  it('pesos por valoración y por cuantiles', () => {
    expect(weightByRating(5)).toBe('xl');
    expect(weightByRating(null)).toBe('s');
    const w = weightByQuantile([1, 2, 3, 4, 5, 6, 7, 8, 9, 100, null]);
    expect(w(100)).toBe('xl');
    expect(w(null)).toBe('s');
  });

  it('barajado estable y proporción de logos', () => {
    const l = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(seededShuffle(l, 3)).toEqual(seededShuffle(l, 3));
    expect(seededShuffle(l, 3).sort()).toEqual(l);
    const s = logoSize(3, 100);
    expect(s.w / s.h).toBeCloseTo(3);
  });
});
