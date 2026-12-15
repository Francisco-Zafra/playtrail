import { useCallback, useEffect, useRef, useState } from 'react';
import type { SettingsRepository } from '../data/repository';
import { DEFAULT_PREFERENCES, isPriority, isStatus, type Preferences } from '../domain/types';
import { PALETTES } from '../ui/theme';

const LS_KEY = (uid: string) => `playtrail:prefs:${uid}`;

/** Acepta solo valores conocidos; cualquier otra cosa vuelve al valor por defecto. */
export function sanitizePrefs(raw: Partial<Preferences> | null | undefined): Preferences {
  const p = { ...DEFAULT_PREFERENCES };
  if (!raw || typeof raw !== 'object') return p;
  if (raw.theme === 'system' || raw.theme === 'light' || raw.theme === 'dark') p.theme = raw.theme;
  if (raw.palette && raw.palette in PALETTES) p.palette = raw.palette;
  if (raw.sort && ['recent', 'title', 'rating', 'hours', 'estimated', 'shortest'].includes(raw.sort)) p.sort = raw.sort;
  if (raw.status === 'all' || isStatus(raw.status)) p.status = raw.status;
  if (typeof raw.genre === 'string') p.genre = raw.genre.slice(0, 100);
  if (raw.priority === '' || isPriority(raw.priority)) p.priority = raw.priority;
  if (raw.rating !== undefined && ['', '5', '4', '3', 'none'].includes(raw.rating)) p.rating = raw.rating;
  if (raw.collapsed && typeof raw.collapsed === 'object') {
    const c: Preferences['collapsed'] = {};
    for (const k of ['backlog', 'forTwo', 'playing', 'completed', 'abandoned'] as const) if (raw.collapsed[k] === true) c[k] = true;
    p.collapsed = c;
  }
  return p;
}

function readLocal(uid: string): Preferences | null {
  try {
    const s = localStorage.getItem(LS_KEY(uid));
    return s ? sanitizePrefs(JSON.parse(s)) : null;
  } catch {
    return null;
  }
}

/**
 * Preferencias de interfaz (tema, paleta, orden y filtros). Se aplican al instante desde
 * localStorage y se guardan también en el archivo de ajustes de la app.
 */
export function usePreferences(uid: string | null, repo: SettingsRepository | null) {
  const [prefs, setPrefsState] = useState<Preferences>(() => (uid && readLocal(uid)) || DEFAULT_PREFERENCES);
  const timer = useRef<number | undefined>(undefined);
  const dirty = useRef(false);

  useEffect(() => {
    if (!uid || !repo) return;
    const local = readLocal(uid);
    if (local) setPrefsState(local);
    let cancelled = false;
    repo
      .load(uid)
      .then((remote) => {
        if (cancelled || !remote || dirty.current) return;
        const p = sanitizePrefs(remote);
        setPrefsState(p);
        localStorage.setItem(LS_KEY(uid), JSON.stringify(p));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [uid, repo]);

  const setPrefs = useCallback(
    (patch: Partial<Preferences>) => {
      dirty.current = true;
      setPrefsState((prev) => {
        const next = { ...prev, ...patch };
        if (uid) {
          try {
            localStorage.setItem(LS_KEY(uid), JSON.stringify(next));
          } catch {
            /* almacenamiento lleno o bloqueado: se ignora */
          }
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => repo?.save(uid, next).catch(() => {}), 800);
        }
        return next;
      });
    },
    [uid, repo],
  );

  return [prefs, setPrefs] as const;
}
