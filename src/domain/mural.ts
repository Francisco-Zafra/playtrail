/**
 * Composición del mural (póster): las piezas (logos o círculos) se colocan de mayor a menor en
 * una espiral que sale del centro, en el primer hueco libre, y después todo se escala para caber
 * en la zona útil del póster.
 */
export type Weight = 's' | 'm' | 'l' | 'xl';

export interface Piece {
  w: number;
  h: number;
}
export interface Placed extends Piece {
  x: number; // esquina superior izquierda, en coordenadas del póster
  y: number;
}

export const FORMATS = {
  wide: { w: 1120, h: 630, label: '16:9' },
  square: { w: 820, h: 820, label: '1:1' },
  tall: { w: 760, h: 950, label: '4:5' },
} as const;
export type Format = keyof typeof FORMATS;

/** Zona útil del póster: márgenes laterales de 48 px, superior e inferior de 72 px. */
export const BOX = { left: 48, right: 48, top: 72, bottom: 72 };

/** Diámetro de referencia de cada peso. */
export const DIAMETER: Record<Weight, number> = { s: 54, m: 72, l: 92, xl: 118 };

export function weightByRating(rating: number | null): Weight {
  return rating === 5 ? 'xl' : rating === 4 ? 'l' : rating === 3 ? 'm' : 's';
}

/** Peso por cuantiles de una magnitud (p. ej. duración): el 15 % mayor es xl, etc. */
export function weightByQuantile(values: (number | null)[]): (v: number | null) => Weight {
  const sorted = values.map((v) => v ?? 0).sort((a, b) => a - b);
  const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
  const [q25, q55, q85] = [q(0.25), q(0.55), q(0.85)];
  return (v) => {
    const h = v ?? 0;
    if (!h) return 's';
    return h >= q85 ? 'xl' : h >= q55 ? 'l' : h >= q25 ? 'm' : 's';
  };
}

/** Tamaño de un logo de proporción `ratio` con la misma superficie visual que un círculo de diámetro `d`. */
export function logoSize(ratio: number, d: number): Piece {
  const r = Math.min(Math.max(ratio, 0.6), 4.5);
  const w = Math.sqrt(d * d * 0.95 * r);
  return { w, h: w / r };
}

/** Barajado estable a partir de una semilla. */
export function seededShuffle<T>(list: T[], seed: number): T[] {
  const out = list.slice();
  let s = (seed * 2654435761) >>> 0 || 1;
  const rnd = () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const RANK: Record<Weight, number> = { xl: 3, l: 2, m: 1, s: 0 };

/** De mayor a menor, con desempate aleatorio: los primeros quedan en el centro del mural. */
export function biggestFirst<T extends { weight: Weight }>(items: T[], seed: number): T[] {
  return seededShuffle(items, seed).sort((a, b) => RANK[b.weight] - RANK[a.weight]);
}

const overlaps = (a: Placed, b: Placed, pad: number) =>
  a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;

/**
 * Composición orgánica: cada pieza se coloca en el primer hueco libre de una espiral que sale del
 * centro (como una nube de palabras), estirada con la proporción del póster. Después el conjunto
 * se escala y se centra en la zona útil.
 */
export function layoutPoster(pieces: Piece[], format: Format, pad = 6): { placed: Placed[]; scale: number } {
  const F = FORMATS[format];
  const boxW = F.w - BOX.left - BOX.right;
  const boxH = F.h - BOX.top - BOX.bottom;
  if (!pieces.length) return { placed: [], scale: 1 };
  // Se prueban varias deformaciones de la espiral y se queda la que mejor llena el póster.
  let best: { placed: Placed[]; scale: number } | null = null;
  for (const stretch of [0.8, 1, 1.25, 1.6]) {
    const r = spiralLayout(pieces, (boxW / boxH) * stretch, pad, boxW, boxH);
    if (!best || r.scale > best.scale + 1e-6) best = r;
  }
  return best!;
}

function spiralLayout(pieces: Piece[], aspect: number, pad: number, boxW: number, boxH: number): { placed: Placed[]; scale: number } {
  const raw: Placed[] = [];
  for (const p of pieces) {
    let spot: Placed = { x: -p.w / 2, y: -p.h / 2, w: p.w, h: p.h };
    // Paso angular inverso al radio: la espiral avanza ~3 px por paso en cualquier vuelta.
    for (let a = 0, i = 0; i < 60000; i++) {
      const r = 2.2 * a;
      spot = { x: Math.cos(a) * r * Math.sqrt(aspect) - p.w / 2, y: (Math.sin(a) * r) / Math.sqrt(aspect) - p.h / 2, w: p.w, h: p.h };
      if (!raw.some((q) => overlaps(spot, q, pad))) break;
      a += 3 / Math.max(r, 3);
    }
    raw.push(spot);
  }

  const minX = Math.min(...raw.map((p) => p.x));
  const minY = Math.min(...raw.map((p) => p.y));
  const bw = Math.max(...raw.map((p) => p.x + p.w)) - minX;
  const bh = Math.max(...raw.map((p) => p.y + p.h)) - minY;
  const scale = Math.min(1.5, boxW / bw, boxH / bh);
  const ox = BOX.left + (boxW - bw * scale) / 2;
  const oy = BOX.top + (boxH - bh * scale) / 2;
  const placed = raw.map((p) => ({ x: ox + (p.x - minX) * scale, y: oy + (p.y - minY) * scale, w: p.w * scale, h: p.h * scale }));
  return { placed, scale };
}
