import type * as React from 'react';
import type { Rating, Status } from '../domain/types';
import type { CardActions } from './components/GameCard';

const KEY_STATUS: Record<string, Status> = { j: 'playing', p: 'backlog', c: 'completed', a: 'abandoned' };

/** Atajos de las tarjetas: flechas para moverse, letras para el estado, números para valorar y Supr para quitar. */
export function useCardKeys(rootRef: React.RefObject<HTMLElement | null>, actions: CardActions) {
  const moveFocus = (el: HTMLElement, k: string) => {
    const all = Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[data-cover]') ?? []);
    const i = all.indexOf(el);
    if (i < 0) return;
    if (k === 'arrowright' || k === 'arrowleft') return all[i + (k === 'arrowright' ? 1 : -1)]?.focus();
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const down = k === 'arrowdown';
    let best: HTMLElement | null = null;
    let bestTop: number | null = null;
    let bestDx = Infinity;
    for (const x of all) {
      const q = x.getBoundingClientRect();
      const dx = Math.abs(q.left + q.width / 2 - cx);
      if (down ? q.top <= r.top + 4 : q.top >= r.top - 4) continue;
      if (bestTop === null || (down ? q.top < bestTop - 4 : q.top > bestTop + 4)) {
        bestTop = q.top;
        best = x;
        bestDx = dx;
      } else if (Math.abs(q.top - bestTop) <= 4 && dx < bestDx) {
        best = x;
        bestDx = dx;
      }
    }
    best?.focus();
  };

  return (e: React.KeyboardEvent<HTMLButtonElement>, gameId: string) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (KEY_STATUS[k]) {
      e.preventDefault();
      return actions.setStatus(gameId, KEY_STATUS[k]);
    }
    if (/^[0-5]$/.test(k)) {
      e.preventDefault();
      return actions.rate(gameId, (Number(k) || null) as Rating | null, true);
    }
    if (k === 'delete' || k === 'backspace') {
      e.preventDefault();
      return actions.remove(gameId);
    }
    if (k.startsWith('arrow')) {
      e.preventDefault();
      moveFocus(e.currentTarget, k);
    }
  };
}
