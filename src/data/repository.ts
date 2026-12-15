import type { LibraryEntry, Preferences } from '../domain/types';

/** Campos personales que pueden modificarse después del alta. */
export type EntryPatch = Partial<Pick<LibraryEntry, 'status' | 'rating' | 'hoursPlayed' | 'priority' | 'forTwo' | 'game'>>;

/**
 * Acceso a la biblioteca privada de un usuario. Los componentes dependen de esta interfaz,
 * no del almacenamiento concreto, para poder sustituir la persistencia (o simularla en pruebas).
 */
export interface LibraryRepository {
  subscribe(uid: string, onChange: (entries: LibraryEntry[]) => void, onError: (e: Error) => void): () => void;
  /** Alta de un juego. createdAt/updatedAt los fija el servidor. */
  add(uid: string, entry: Omit<LibraryEntry, 'createdAt' | 'updatedAt'>): Promise<void>;
  update(uid: string, gameId: string, patch: EntryPatch): Promise<void>;
  remove(uid: string, gameId: string): Promise<void>;
  /** Vuelve a crear un registro conservando su createdAt (deshacer un borrado). */
  restore(uid: string, entry: LibraryEntry): Promise<void>;
}

export interface SettingsRepository {
  load(uid: string): Promise<Partial<Preferences> | null>;
  save(uid: string, prefs: Preferences): Promise<void>;
}
