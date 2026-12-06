import type * as React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { rawgResized } from '../../catalog/rawg';
import {
  BOX,
  DIAMETER,
  FORMATS,
  biggestFirst,
  layoutPoster,
  logoSize,
  weightByQuantile,
  weightByRating,
  type Format,
  type Placed,
  type Weight,
} from '../../domain/mural';
import type { LibraryEntry, Status } from '../../domain/types';
import { generatedCover, type Palette } from '../theme';
import { Chevron } from '../components/primitives';
import { fmtDuration } from '../components/GameCard';
import { GameDetail } from '../components/GameDetail';
import { saveFile } from '../../platform';

/**
 * Mural: póster con los logos de tus juegos, listo para compartir (diseño «Mural (rediseño)»).
 * Logos transparentes del CDN de Steam cuando hay AppID; si no, la imagen del juego en círculo; si
 * no hay imagen, un círculo con el título. La misma composición se pinta en el DOM y, al
 * descargar, en un canvas (Steam y RAWG permiten CORS).
 */
type Filter = Extract<Status, 'completed' | 'playing' | 'backlog'> | 'all';
type SizeBy = 'rating' | 'duration' | 'equal';

const FILTERS: [Filter, string][] = [
  ['completed', 'Completados'],
  ['playing', 'Jugando'],
  ['backlog', 'Backlog'],
  ['all', 'Todos'],
];
const POSTER_TITLE: Record<Filter, string> = { completed: 'Completados', playing: 'Jugando', backlog: 'Backlog', all: 'Mi biblioteca' };
const SIZES: [SizeBy, string][] = [
  ['rating', 'Valoración'],
  ['duration', 'Duración'],
  ['equal', 'Igual'],
];
const LEGEND: Record<SizeBy, string> = { rating: 'Tamaño según valoración', duration: 'Tamaño según duración', equal: '' };

// Póster claro (muchos logos se pierden sobre negro); una sombra suave hace legibles los blancos.
const POSTER_BG = '#A8C0CC';

/** Textura de cuadrícula fina, en CSS (pantalla) y en el canvas (PNG). */
const GRID = 24;
const gridCss = (ink: string): React.CSSProperties => ({
  backgroundImage: `linear-gradient(rgba(${ink},.08) 1px, transparent 1px), linear-gradient(90deg, rgba(${ink},.08) 1px, transparent 1px)`,
  backgroundSize: `${GRID}px ${GRID}px`,
});
function drawGrid(ctx: CanvasRenderingContext2D, ink: string, w: number, h: number) {
  ctx.fillStyle = `rgba(${ink},.08)`;
  for (let x = 0; x < w; x += GRID) ctx.fillRect(x, 0, 1, h);
  for (let y = 0; y < h; y += GRID) ctx.fillRect(0, y, w, 1);
}

/** Tinta, sombra de logos y borde de círculos según lo claro u oscuro que sea el fondo. */
function posterInk(bg: string) {
  const n = parseInt(bg.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.25;
  return light
    ? { ink: '23,23,23', shadow: 'rgba(0,0,0,.55)', ring: 'rgba(0,0,0,.12)' }
    : { ink: '242,242,242', shadow: 'rgba(255,255,255,.25)', ring: 'rgba(255,255,255,.14)' };
}

type Visual =
  | { kind: 'logo'; img: HTMLImageElement; src: string; sx: number; sy: number; sw: number; sh: number }
  | { kind: 'circle'; img: HTMLImageElement; src: string }
  | { kind: 'none' };

const steamLogo = (appId: string) => `https://shared.steamstatic.com/store_item_assets/steam/apps/${appId}/logo.png`;

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => resolve(img.naturalWidth > 1 ? img : null);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Recorta los márgenes transparentes del logo para que el póster quede compacto. */
function opaqueBox(img: HTMLImageElement) {
  const full = { sx: 0, sy: 0, sw: img.naturalWidth, sh: img.naturalHeight };
  try {
    const w = Math.min(img.naturalWidth, 400);
    const h = Math.max(1, Math.round((img.naturalHeight * w) / img.naturalWidth));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (data[(y * w + x) * 4 + 3] > 16) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
    if (x1 < 0) return full;
    const k = img.naturalWidth / w;
    return { sx: x0 * k, sy: y0 * k, sw: (x1 - x0 + 1) * k, sh: (y1 - y0 + 1) * k };
  } catch {
    return full;
  }
}

async function resolveVisual(e: LibraryEntry): Promise<Visual> {
  const g = e.game;
  if (g.externalIds.steamAppId) {
    const src = steamLogo(g.externalIds.steamAppId);
    const img = await loadImage(src);
    if (img) return { kind: 'logo', img, src, ...opaqueBox(img) };
  }
  for (const src of [rawgResized(g.backdropUrl), g.backdropUrl, g.coverUrl]) {
    if (!src) continue;
    const img = await loadImage(src);
    if (img) return { kind: 'circle', img, src };
  }
  return { kind: 'none' };
}

interface Item {
  entry: LibraryEntry;
  visual: Visual;
  weight: Weight;
}

const tip = (e: LibraryEntry) =>
  e.game.title + (e.rating ? ` · ${e.rating}/5` : '') + (e.game.estimatedHours != null ? ` · ${fmtDuration(e.game.estimatedHours)}` : '');

/** Pieza en el DOM: logo recortado, imagen en círculo o círculo con el título. */
function PieceView({ item, p, index, palette, onOpen }: { item: Item; p: Placed; index: number; palette: Palette; onOpen(): void }) {
  const v = item.visual;
  const style: React.CSSProperties = { left: p.x, top: p.y, width: p.w, height: p.h, animationDelay: `${index * 14}ms` };
  if (v.kind === 'logo') {
    const k = p.w / v.sw;
    return (
      <button type="button" className="mw logo" title={tip(item.entry)} aria-label={tip(item.entry)} style={style} onClick={onOpen}>
        <span className="crop">
          <img
            src={v.src}
            alt=""
            crossOrigin="anonymous"
            referrerPolicy="no-referrer"
            style={{ width: v.img.naturalWidth * k, height: v.img.naturalHeight * k, left: -v.sx * k, top: -v.sy * k }}
          />
        </span>
      </button>
    );
  }
  if (v.kind === 'circle')
    return (
      <button type="button" className="mw circle" title={tip(item.entry)} aria-label={tip(item.entry)} style={style} onClick={onOpen}>
        <img src={v.src} alt="" crossOrigin="anonymous" referrerPolicy="no-referrer" />
      </button>
    );
  const gc = generatedCover(item.entry.gameId, palette.cover);
  return (
    <button
      type="button"
      className="mw circle gen"
      title={tip(item.entry)}
      aria-label={tip(item.entry)}
      style={{ ...style, background: gc.bg, color: gc.ink, fontSize: Math.max(8, p.w * 0.13), padding: p.w * 0.12 }}
      onClick={onOpen}
    >
      <span>{item.entry.game.title}</span>
    </button>
  );
}

/* ---------- Exportación a PNG ---------- */

const BRAND_PATH = 'M5 2h6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM16 5v11a2 2 0 0 1-2 2H7';

function wrapText(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const w of text.split(/\s+/)) {
    const t = cur ? cur + ' ' + w : w;
    if (ctx.measureText(t).width > max && cur) {
      lines.push(cur);
      cur = w;
    } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 4);
}

/** Texto con espaciado entre letras (sin depender de ctx.letterSpacing). */
function spaced(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number, align: 'left' | 'right') {
  const chars = [...text];
  const width = chars.reduce((s, ch) => s + ctx.measureText(ch).width, 0) + spacing * (chars.length - 1);
  let cx = align === 'left' ? x : x - width;
  ctx.textAlign = 'left';
  for (const ch of chars) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + spacing;
  }
}

function renderPoster(items: Item[], placed: Placed[], format: Format, title: string, count: string, legend: string, palette: Palette): HTMLCanvasElement {
  const bg = POSTER_BG;
  const P = posterInk(bg);
  const F = FORMATS[format];
  const S = 2; // resolución doble
  const c = document.createElement('canvas');
  c.width = F.w * S;
  c.height = F.h * S;
  const ctx = c.getContext('2d')!;
  ctx.scale(S, S);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, F.w, F.h);
  drawGrid(ctx, P.ink, F.w, F.h);

  // Cabecera y pie.
  ctx.textBaseline = 'alphabetic';
  ctx.font = '400 12px Inter, system-ui, sans-serif';
  ctx.fillStyle = `rgba(${P.ink},.5)`;
  spaced(ctx, title.toUpperCase(), 40, 44, 1.7, 'left');
  spaced(ctx, count, F.w - 40, 44, 1.7, 'right');
  ctx.fillStyle = `rgba(${P.ink},.5)`;
  ctx.textAlign = 'left';
  ctx.fillText(legend, 40, F.h - 24);
  ctx.font = '600 12px Inter, system-ui, sans-serif';
  ctx.fillStyle = `rgba(${P.ink},.75)`;
  ctx.textAlign = 'right';
  const brandW = ctx.measureText('Playtrail').width;
  ctx.fillText('Playtrail', F.w - 40, F.h - 24);
  ctx.save();
  ctx.translate(F.w - 40 - brandW - 7 - 14, F.h - 24 - 11.5);
  ctx.scale(14 / 20, 14 / 20);
  ctx.strokeStyle = `rgba(${P.ink},.75)`;
  ctx.lineWidth = 1.8;
  ctx.lineCap = 'round';
  ctx.stroke(new Path2D(BRAND_PATH));
  ctx.restore();

  items.forEach((it, i) => {
    const p = placed[i];
    const v = it.visual;
    if (v.kind === 'logo') {
      ctx.save();
      ctx.shadowColor = P.shadow;
      ctx.shadowBlur = 5;
      ctx.drawImage(v.img, v.sx, v.sy, v.sw, v.sh, p.x, p.y, p.w, p.h);
      ctx.restore();
      return;
    }
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2, r = p.w / 2;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    if (v.kind === 'circle') {
      const s = Math.min(v.img.naturalWidth, v.img.naturalHeight);
      ctx.drawImage(v.img, (v.img.naturalWidth - s) / 2, (v.img.naturalHeight - s) / 2, s, s, p.x, p.y, p.w, p.h);
    } else {
      const gc = generatedCover(it.entry.gameId, palette.cover);
      ctx.fillStyle = gc.bg;
      ctx.fillRect(p.x, p.y, p.w, p.h);
      ctx.fillStyle = gc.ink;
      ctx.font = `600 ${Math.max(8, p.w * 0.13)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const lines = wrapText(ctx, it.entry.game.title, p.w * 0.76);
      const lh = p.w * 0.15;
      lines.forEach((l, j) => ctx.fillText(l, cx, cy + (j - (lines.length - 1) / 2) * lh));
      ctx.textBaseline = 'alphabetic';
    }
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, r - 0.5, 0, Math.PI * 2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = P.ring;
    ctx.stroke();
  });
  return c;
}

/* ---------- Vista ---------- */

export function MuralView({ entries, palette }: { entries: LibraryEntry[]; palette: Palette }) {
  const [filter, setFilter] = useState<Filter>('completed');
  const [sizeBy, setSizeBy] = useState<SizeBy>('rating');
  const [format, setFormat] = useState<Format>('wide');
  const [seed, setSeed] = useState(1);
  const [visuals, setVisuals] = useState<Map<string, Visual>>(new Map());
  const [avail, setAvail] = useState(0);
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const openEntry = openId ? entries.find((e) => e.gameId === openId) : undefined;
  const bg = POSTER_BG;
  const ink = posterInk(bg);
  const stageRef = useRef<HTMLDivElement>(null);

  const list = useMemo(() => entries.filter((e) => filter === 'all' || e.status === filter), [entries, filter]);

  // Carga de imágenes (se recuerdan entre filtros).
  useEffect(() => {
    let alive = true;
    const missing = list.filter((e) => !visuals.has(e.gameId));
    if (!missing.length) return;
    void Promise.all(missing.map(async (e) => [e.gameId, await resolveVisual(e)] as const)).then((pairs) => {
      if (!alive) return;
      setVisuals((prev) => {
        const next = new Map(prev);
        for (const [id, v] of pairs) next.set(id, v);
        return next;
      });
    });
    return () => {
      alive = false;
    };
  }, [list, visuals]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setAvail(el.clientWidth));
    ro.observe(el);
    setAvail(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const loaded = list.filter((e) => visuals.has(e.gameId)).length;
  const ready = loaded === list.length;

  const { items, placed } = useMemo(() => {
    if (!ready) return { items: [] as Item[], placed: [] as Placed[] };
    const byDuration = weightByQuantile(list.map((e) => e.game.estimatedHours));
    const weighted: Item[] = list.map((entry) => ({
      entry,
      visual: visuals.get(entry.gameId)!,
      weight: sizeBy === 'equal' ? 'm' : sizeBy === 'rating' ? weightByRating(entry.rating) : byDuration(entry.game.estimatedHours),
    }));
    const seq = biggestFirst(weighted, seed);
    const pieces = seq.map((it) => {
      const d = DIAMETER[it.weight];
      return it.visual.kind === 'logo' ? logoSize(it.visual.sw / it.visual.sh, d) : { w: d * 0.92, h: d * 0.92 };
    });
    return { items: seq, placed: layoutPoster(pieces, format).placed };
  }, [ready, list, visuals, sizeBy, seed, format]);

  const F = FORMATS[format];
  const fit = avail ? Math.min(1, avail / F.w) : 1;
  const n = list.length;
  const count = n === 1 ? '1 juego' : `${n} juegos`;

  const download = async () => {
    setBusy(true);
    try {
      await document.fonts?.ready;
      const canvas = renderPoster(items, placed, format, POSTER_TITLE[filter], String(n), LEGEND[sizeBy], palette);
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
      if (!blob) throw new Error('canvas');
      const name = `playtrail-mural-${filter}-${F.label.replace(':', 'x')}.png`;
      await saveFile(name, { name: 'Imagen PNG', extensions: ['png'] }, new Uint8Array(await blob.arrayBuffer()));
    } catch {
      alert('No se pudo generar o guardar la imagen.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="main page wide mural">
      <div className="mu-top">
        <div className="mu-head">
          <div className="titlerow">
            <h1>Mural</h1>
            <span className="count">{count}</span>
          </div>
          <p className="mu-sub">Un póster con tus juegos, listo para compartir.</p>
        </div>
        <div className="mu-actions">
          <button type="button" className="mu-btn2" onClick={() => setSeed((s) => s + 1)} disabled={!ready || !n}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M16 4h4v4M4 20l16-16M20 16v4h-4M15 15l5 5M4 4l5 5" />
            </svg>
            Reordenar
          </button>
          <button type="button" className="mu-btn1" onClick={() => void download()} disabled={!ready || !n || busy}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
            </svg>
            {busy ? 'Generando…' : 'Descargar PNG'}
          </button>
        </div>
      </div>

      <div className="mu-controls">
        <span className="selw">
          <select className="sel strong" aria-label="Qué juegos mostrar" value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
            {FILTERS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <Chevron />
        </span>
        <div className="mu-group">
          <span className="mu-lbl" id="mu-sz">
            Tamaño
          </span>
          <div className="mu-seg" role="radiogroup" aria-labelledby="mu-sz">
            {SIZES.map(([v, l]) => (
              <button key={v} type="button" role="radio" aria-checked={sizeBy === v} className={sizeBy === v ? 'on' : ''} onClick={() => setSizeBy(v)}>
                {l}
              </button>
            ))}
          </div>
        </div>
        <div className="mu-group">
          <span className="mu-lbl" id="mu-fm">
            Formato
          </span>
          <div className="mu-seg" role="radiogroup" aria-labelledby="mu-fm">
            {(Object.keys(FORMATS) as Format[]).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={format === k} className={format === k ? 'on' : ''} onClick={() => setFormat(k)}>
                {FORMATS[k].label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div ref={stageRef} className="mu-stage" style={{ height: F.h * fit + 8 }}>
        <div
          className="mu-poster"
          role="img"
          aria-label={`Mural de ${n} juegos: ${POSTER_TITLE[filter]}`}
          style={{ width: F.w, height: F.h, transform: `translateX(-50%) scale(${fit})`, ...gridCss(ink.ink), backgroundColor: bg, color: `rgb(${ink.ink})`, ['--pink' as string]: ink.ink, ['--pshadow' as string]: ink.shadow, ['--pring' as string]: ink.ring }}
        >
          <div className="mu-ptop">
            <span>{POSTER_TITLE[filter]}</span>
            <span className="tnum">{n}</span>
          </div>
          {!ready && n > 0 && (
            <div className="mu-loading" aria-live="polite" style={{ top: BOX.top, bottom: BOX.bottom }}>
              Cargando imágenes… {loaded}/{n}
            </div>
          )}
          <div className="mu-wall" key={`${filter}-${sizeBy}-${format}-${seed}`}>
            {items.map((it, i) => (
              <PieceView key={it.entry.gameId} item={it} p={placed[i]} index={i} palette={palette} onOpen={() => setOpenId(it.entry.gameId)} />
            ))}
          </div>
          <div className="mu-pfoot">
            <span>{LEGEND[sizeBy]}</span>
            <span className="mu-brand">
              <svg width="14" height="14" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <rect x="3" y="2" width="10" height="14" rx="2" stroke="currentColor" strokeWidth="1.8" />
                <path d="M16 5v11a2 2 0 0 1-2 2H7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
              Playtrail
            </span>
          </div>
        </div>
      </div>

      {openEntry && <GameDetail entry={openEntry} palette={palette} onClose={() => setOpenId(null)} />}

      {n === 0 && <p className="mu-empty">Aún no hay juegos en esta lista.</p>}

      <p className="attrib mu-attrib">
        Logos de Steam e imágenes de{' '}
        <a href="https://rawg.io/" target="_blank" rel="noreferrer">
          RAWG
        </a>
        .
      </p>
    </main>
  );
}
