import { normalizeGame } from '../domain/catalogGame';
import type { LibraryEntry } from '../domain/types';
import { isPriority, isRating, isStatus } from '../domain/types';

/** Formato de las copias de seguridad (y del archivo exportado de la versión web). */
export const BACKUP_FORMAT = 'playtrail-library';
export const BACKUP_VERSION = 1;

/** Acepta milisegundos o fecha ISO. */
function time(v: unknown, fallback: number): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const t = Date.parse(v);
    if (!Number.isNaN(t)) return t;
  }
  return fallback;
}

/** Valida un registro leído de disco o de una copia; null si no es utilizable. */
export function parseEntry(raw: unknown, now = Date.now()): LibraryEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  const game = d.game as Record<string, unknown> | undefined;
  if (typeof d.gameId !== 'string' || !d.gameId || !isStatus(d.status) || !game || typeof game !== 'object' || typeof game.title !== 'string')
    return null;
  const createdAt = time(d.createdAt, now);
  return {
    gameId: d.gameId,
    status: d.status,
    rating: isRating(d.rating) ? d.rating : null,
    hoursPlayed: typeof d.hoursPlayed === 'number' && Number.isFinite(d.hoursPlayed) ? d.hoursPlayed : null,
    priority: isPriority(d.priority) ? d.priority : null,
    ...(d.forTwo === true ? { forTwo: true } : {}),
    createdAt,
    updatedAt: time(d.updatedAt, createdAt),
    game: normalizeGame(game, d.gameId),
  };
}

/** Registros válidos de una lista, sin repetir gameId (gana el primero). */
export function parseEntries(list: unknown, now = Date.now()): LibraryEntry[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: LibraryEntry[] = [];
  for (const raw of list) {
    const e = parseEntry(raw, now);
    if (e && !seen.has(e.gameId)) {
      seen.add(e.gameId);
      out.push(e);
    }
  }
  return out;
}

export function serializeBackup(entries: LibraryEntry[], now = new Date()): string {
  return JSON.stringify(
    {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: now.toISOString(),
      entries: entries.map((e) => ({ ...e, createdAt: new Date(e.createdAt).toISOString(), updatedAt: new Date(e.updatedAt).toISOString() })),
    },
    null,
    2,
  );
}

export class BackupFormatError extends Error {}

/** Lee una copia de seguridad. Lanza BackupFormatError si no lo es. */
export function parseBackup(text: string): { entries: LibraryEntry[]; invalid: number } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BackupFormatError('El archivo no es un JSON válido.');
  }
  const d = data as Record<string, unknown> | null;
  if (!d || d.format !== BACKUP_FORMAT || !Array.isArray(d.entries)) throw new BackupFormatError('El archivo no es una copia de Playtrail.');
  if (d.version !== BACKUP_VERSION) throw new BackupFormatError(`Versión de copia no compatible (${String(d.version)}).`);
  const entries = parseEntries(d.entries);
  return { entries, invalid: d.entries.length - entries.length };
}
