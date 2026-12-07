import { useCallback, useEffect, useRef, useState } from 'react';
import type { EntryPatch, LibraryRepository } from '../data/repository';
import type { CatalogGame, LibraryEntry } from '../domain/types';

export interface Toast {
  id: number;
  text: string;
  canUndo: boolean;
  /** Deshacer propio (p. ej. un descarte en Descubrir); si no hay, se deshace el último cambio de la biblioteca. */
  onUndo?: () => void;
}

type UndoOp =
  | { kind: 'patch'; gameId: string; before: EntryPatch }
  | { kind: 'added'; gameId: string }
  | { kind: 'removed'; entry: LibraryEntry };

/**
 * Biblioteca del usuario, con mutaciones optimistas (el repositorio avisa
 * del cambio al instante y guarda después), historial para deshacer y avisos.
 */
export function useLibrary(uid: string, repo: LibraryRepository) {
  const [entries, setEntries] = useState<LibraryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const history = useRef<UndoOp[]>([]);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const toastTimer = useRef<number | undefined>(undefined);
  const toastId = useRef(0);

  useEffect(() => {
    setLoading(true);
    return repo.subscribe(
      uid,
      (list) => {
        setEntries(list);
        setLoading(false);
        setError(null);
      },
      (e) => {
        setLoading(false);
        setError(e.message || 'No se pudo cargar la biblioteca.');
      },
    );
  }, [uid, repo]);

  const showToast = useCallback((text: string, canUndo: boolean, onUndo?: () => void) => {
    const id = ++toastId.current;
    setToast({ id, text, canUndo, ...(onUndo ? { onUndo } : {}) });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast((t) => (t && t.id === id ? null : t)), 5000);
  }, []);

  const fail = useCallback((e: unknown) => showToast(`No se pudo guardar: ${(e as Error).message ?? 'error'}`, false), [showToast]);

  const push = (op: UndoOp) => {
    history.current = [...history.current, op].slice(-40);
  };
  const find = (gameId: string) => entriesRef.current.find((e) => e.gameId === gameId);

  const update = useCallback(
    (gameId: string, patch: EntryPatch, text?: string) => {
      const e = find(gameId);
      if (!e) return;
      const before: EntryPatch = {};
      let changed = false;
      for (const k of Object.keys(patch) as (keyof EntryPatch)[]) {
        (before as Record<string, unknown>)[k] = e[k];
        if (e[k] !== patch[k]) changed = true;
      }
      if (!changed) return;
      push({ kind: 'patch', gameId, before });
      repo.update(uid, gameId, patch).catch(fail);
      if (text) showToast(text, true);
    },
    [uid, repo, showToast, fail],
  );

  const add = useCallback(
    async (entry: Omit<LibraryEntry, 'createdAt' | 'updatedAt'>, text: string) => {
      await repo.add(uid, entry);
      push({ kind: 'added', gameId: entry.gameId });
      showToast(text, true);
    },
    [uid, repo, showToast],
  );

  const remove = useCallback(
    (gameId: string) => {
      const e = find(gameId);
      if (!e) return;
      push({ kind: 'removed', entry: e });
      repo.remove(uid, gameId).catch(fail);
      showToast(`${e.game.title} quitado de la biblioteca`, true);
    },
    [uid, repo, showToast, fail],
  );

  /** Cambia datos del juego elegidos por el usuario (carátula, logo…): se puede deshacer. */
  const patchGame = useCallback(
    (gameId: string, patch: Partial<CatalogGame>, text: string) => {
      const e = find(gameId);
      if (e) update(gameId, { game: { ...e.game, ...patch } }, text);
    },
    [update],
  );

  /**
   * Completa datos del juego obtenidos automáticamente (p. ej. tiempos de IGDB): sin aviso ni
   * deshacer.
   */
  const enrichGame = useCallback(
    async (gameId: string, patch: Partial<CatalogGame>) => {
      const e = find(gameId);
      if (!e) return;
      await repo.update(uid, gameId, { game: { ...e.game, ...patch, externalIds: { ...e.game.externalIds, ...patch.externalIds } } });
    },
    [uid, repo],
  );

  const undo = useCallback(() => {
    const op = history.current[history.current.length - 1];
    if (!op) {
      setToast(null);
      return;
    }
    history.current = history.current.slice(0, -1);
    const p =
      op.kind === 'patch'
        ? repo.update(uid, op.gameId, op.before)
        : op.kind === 'added'
          ? repo.remove(uid, op.gameId)
          : repo.restore(uid, op.entry);
    p.then(() => showToast('Cambio deshecho', false)).catch(fail);
  }, [uid, repo, showToast, fail]);

  return { entries, loading, error, toast, update, add, remove, undo, showToast, patchGame, enrichGame };
}
