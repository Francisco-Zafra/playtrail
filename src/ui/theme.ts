import type { CSSProperties } from 'react';
import type { PaletteId, Status } from '../domain/types';

/** Tokens de color del diseño aprobado (canvas «Biblioteca de videojuegos», paletas A–D). */
export interface Tokens {
  bg: string;
  sunk: string;
  raised: string;
  fg: string;
  muted: string;
  line: string;
  hover: string;
  staroff: string;
  danger: string;
  accent: string;
  onaccent: string;
  accentink: string;
  star: string;
  tabline: string;
  dots: Record<Status, string>;
}

export interface Palette {
  name: string;
  /** Saturaciones y luminosidades de las carátulas generadas. */
  cover: [number, number, number, number, number, number];
  light: Tokens;
  dark: Tokens;
}

const dots = (playing: string, backlog: string, completed: string, abandoned: string) => ({ playing, backlog, completed, abandoned });

export const PALETTES: Record<PaletteId, Palette> = {
  sobrio: {
    name: 'Sobria',
    cover: [22, 28, 36, 28, 45, 68],
    light: { bg: '#FFFFFF', sunk: '#F5F5F4', raised: '#FFFFFF', fg: '#171717', muted: '#6B6B6B', line: '#E8E8E6', hover: 'rgba(0,0,0,.045)', staroff: '#D6D6D3', danger: '#B42318',
      accent: '#3B5BDB', onaccent: '#FFFFFF', accentink: '#3B5BDB', star: '#171717', tabline: '#171717',
      dots: dots('#C98A00', '#3B6FE0', '#24875A', '#A3A3A3') },
    dark: { bg: '#121212', sunk: '#1A1A1A', raised: '#222222', fg: '#EDEDED', muted: '#9C9C9C', line: '#2A2A2A', hover: 'rgba(255,255,255,.06)', staroff: '#3D3D3D', danger: '#F28B82',
      accent: '#3B5BDB', onaccent: '#FFFFFF', accentink: '#7D97F0', star: '#EDEDED', tabline: '#EDEDED',
      dots: dots('#E3B341', '#7DA2F7', '#56C28F', '#7A7A7A') },
  },
  calido: {
    name: 'Cálida',
    cover: [40, 46, 54, 30, 50, 70],
    light: { bg: '#FBF8F3', sunk: '#F3EDE4', raised: '#FFFFFF', fg: '#1E1A16', muted: '#6E655B', line: '#E8E0D4', hover: 'rgba(70,40,10,.05)', staroff: '#DDD3C4', danger: '#B42318',
      accent: '#C2501B', onaccent: '#FFFFFF', accentink: '#C2501B', star: '#E0901F', tabline: '#C2501B',
      dots: dots('#E0901F', '#3F7FD8', '#3A9A5B', '#B3A696') },
    dark: { bg: '#171411', sunk: '#1F1B17', raised: '#29231E', fg: '#F2ECE4', muted: '#A99E91', line: '#302922', hover: 'rgba(255,240,220,.06)', staroff: '#40372E', danger: '#F28B82',
      accent: '#E8743C', onaccent: '#1E1A16', accentink: '#F08A55', star: '#F0A43A', tabline: '#E8743C',
      dots: dots('#F0A43A', '#6E9FEA', '#5CB97C', '#80766B') },
  },
  nocturno: {
    name: 'Nocturna',
    cover: [50, 56, 62, 30, 52, 72],
    light: { bg: '#F8F7FC', sunk: '#EFEDF8', raised: '#FFFFFF', fg: '#1A1530', muted: '#625C7E', line: '#E3E0F0', hover: 'rgba(60,40,140,.05)', staroff: '#D8D4EA', danger: '#C0263D',
      accent: '#6C47FF', onaccent: '#FFFFFF', accentink: '#6C47FF', star: '#F2AE00', tabline: '#6C47FF',
      dots: dots('#F2AE00', '#5B8CFF', '#22B26A', '#EE5C78') },
    dark: { bg: '#0D0A1F', sunk: '#15112B', raised: '#1E1938', fg: '#EEEBFF', muted: '#9E98C4', line: '#272148', hover: 'rgba(180,160,255,.07)', staroff: '#342D58', danger: '#FF8A9E',
      accent: '#7C5CFF', onaccent: '#FFFFFF', accentink: '#A28CFF', star: '#FFC233', tabline: '#A28CFF',
      dots: dots('#FFC233', '#6E9BFF', '#3DD68C', '#FF7A90') },
  },
  amarillo: {
    name: 'Amarilla',
    cover: [55, 60, 66, 30, 50, 70],
    light: { bg: '#FFFFFF', sunk: '#F4F4F1', raised: '#FFFFFF', fg: '#111111', muted: '#666666', line: '#EAEAE6', hover: 'rgba(0,0,0,.045)', staroff: '#DADAD5', danger: '#B42318',
      accent: '#FFD21F', onaccent: '#111111', accentink: '#111111', star: '#E8B400', tabline: '#111111',
      dots: dots('#F2B800', '#2F6BFF', '#18A058', '#A0A0A0') },
    dark: { bg: '#0E0E0E', sunk: '#181818', raised: '#212121', fg: '#F5F5F5', muted: '#A3A3A3', line: '#2A2A2A', hover: 'rgba(255,255,255,.06)', staroff: '#3A3A3A', danger: '#F28B82',
      accent: '#FFD21F', onaccent: '#111111', accentink: '#FFD21F', star: '#FFD21F', tabline: '#FFD21F',
      dots: dots('#FFD21F', '#6E9BFF', '#3DD68C', '#8A8A8A') },
  },
};

export const PALETTE_ORDER: PaletteId[] = ['sobrio', 'calido', 'nocturno', 'amarillo'];

export function cssVars(t: Tokens): Record<string, string> {
  return {
    '--bg': t.bg, '--sunk': t.sunk, '--raised': t.raised, '--fg': t.fg, '--muted': t.muted, '--line': t.line,
    '--hover': t.hover, '--staroff': t.staroff, '--danger': t.danger, '--accent': t.accent, '--onaccent': t.onaccent,
    '--accentink': t.accentink, '--star': t.star, '--tabline': t.tabline,
    ...Object.fromEntries(Object.entries(t.dots).map(([k, v]) => [`--dot-${k}`, v])),
  };
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const HUES = [14, 205, 150, 38, 262, 188, 330, 96, 228, 2, 172, 52, 280, 118, 214, 350, 64, 240, 24, 160, 300, 196, 80, 248];

export interface GeneratedCover {
  bg: string;
  ink: string;
  s1: CSSProperties;
  s2: CSSProperties;
}

/** Carátula abstracta del diseño, usada cuando no hay imagen o mientras carga. Determinista por juego. */
export function generatedCover(key: string, k: Palette['cover']): GeneratedCover {
  const h0 = hash(key);
  const h = HUES[h0 % HUES.length];
  const v = (h0 >>> 8) % 5;
  const A = `hsl(${h} ${k[0]}% ${k[3]}%)`;
  const B = `hsl(${h} ${k[1]}% ${k[4]}%)`;
  const C = `hsl(${(h + 28) % 360} ${k[2]}% ${k[5]}%)`;
  const ink = `hsl(${h} 35% 95%)`;
  const V: [CSSProperties, CSSProperties][] = [
    [{ left: '20%', top: '30%', width: '60%', height: '40%', borderRadius: '50%', background: C }, { left: 0, top: '60%', width: '100%', height: '40%', background: B }],
    [{ left: '20%', top: '40%', width: '60%', height: '60%', borderRadius: '999px 999px 0 0', background: B }, { left: '42%', top: '25%', width: '16%', height: '10.67%', borderRadius: '50%', background: C }],
    [{ left: 0, top: '52%', width: '100%', height: '11%', background: B }, { left: 0, top: '67%', width: '100%', height: '33%', background: C, opacity: 0.85 }],
    [{ left: '16%', top: '38%', width: '68%', height: '42%', borderRadius: 4, background: B, transform: 'rotate(-8deg)' }, { left: '60%', top: '27%', width: '24%', height: '16%', borderRadius: '50%', background: C }],
    [{ left: '26%', top: '34%', width: '52%', height: '34.67%', borderRadius: '50%', background: C }, { left: '37%', top: '29%', width: '52%', height: '34.67%', borderRadius: '50%', background: A }],
  ];
  return { bg: A, ink, s1: V[v][0], s2: V[v][1] };
}
