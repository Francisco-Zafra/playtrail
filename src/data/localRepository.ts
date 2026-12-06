import type { LibraryEntry, Preferences } from '../domain/types';
import type { StoreName } from '../platform';
import { parseEntries } from './libraryFile';
import type { EntryPatch, LibraryRepository, SettingsRepository } from './repository';

/** Almacén de texto por nombre (archivos JSON en la app de escritorio). */
export interface TextStore {
  load(name: StoreName): Promise<string | null>;
  save(name: StoreName, contents: string): Promise<void>;
}

const LIBRARY_VERSION = 1;

/**
 * Biblioteca guardada en un único archivo local. Se mantiene en memoria, se avisa a los
 * suscriptores al instante y se escribe el archivo completo tras cada cambio, en orden.
 * Uso de un solo usuario: el uid se ignora.
 */
export class LocalLibraryRepository implements LibraryRepository {
  private entries: LibraryEntry[] = [];
  private loaded: Promise<void> | null = null;
  private loadError: Error | null = null;
  private listeners = new Set<(entries: LibraryEntry[]) => void>();
  private writing: Promise<void> = Promise.resolve();

  constructor(
    private readonly store: TextStore,
    private readonly now: () => number = Date.now,
  ) {}

  private ensureLoaded(): Promise<void> {
    this.loaded ??= this.store
      .load('library')
      .then((text) => {
        if (!text) return;
        const data = JSON.parse(text) as { entries?: unknown };
        this.entries = parseEntries(data?.entries, this.now());
      })
      .catch((e: unknown) => {
      // Si el archivo no se puede leer no se permite escribir: se sobrescribiría la biblioteca.
      this.loadError = new Error(`No se pudo leer la biblioteca: ${(e as Error).message ?? e}`);
    });
    return this.loaded;
  }

  private async ready() {
    await this.ensureLoaded();
    if (this.loadError) throw this.loadError;
  }

  private emit() {
    const snapshot = [...this.entries];
    for (const l of this.listeners) l(snapshot);
  }

  private persist(): Promise<void> {
    const text = JSON.stringify({ version: LIBRARY_VERSION, entries: this.entries });
    this.writing = this.writing.catch(() => {}).then(() => this.store.save('library', text));
    return this.writing;
  }

  private commit(next: LibraryEntry[]) {
    this.entries = next;
    this.emit();
    return this.persist();
  }

  subscribe(_uid: string, onChange: (entries: LibraryEntry[]) => void, onError: (e: Error) => void) {
    this.listeners.add(onChange);
    let active = true;
    this.ensureLoaded().then(() => {
      if (!active) return;
      if (this.loadError) onError(this.loadError);
      else onChange([...this.entries]);
    });
    return () => {
      active = false;
      this.listeners.delete(onChange);
    };
  }

  async add(_uid: string, entry: Omit<LibraryEntry, 'createdAt' | 'updatedAt'>) {
    await this.ready();
    if (this.entries.some((e) => e.gameId === entry.gameId)) throw new Error('Este juego ya está en tu biblioteca.');
    const t = this.now();
    await this.commit([...this.entries, { ...entry, createdAt: t, updatedAt: t }]);
  }

  async update(_uid: string, gameId: string, patch: EntryPatch) {
    await this.ready();
    if (!this.entries.some((e) => e.gameId === gameId)) return;
    const t = this.now();
    await this.commit(this.entries.map((e) => (e.gameId === gameId ? { ...e, ...patch, updatedAt: t } : e)));
  }

  async remove(_uid: string, gameId: string) {
    await this.ready();
    await this.commit(this.entries.filter((e) => e.gameId !== gameId));
  }

  async restore(_uid: string, entry: LibraryEntry) {
    await this.ready();
    const rest = this.entries.filter((e) => e.gameId !== entry.gameId);
    await this.commit([...rest, { ...entry, updatedAt: this.now() }]);
  }

  /** Añade los registros que aún no están (por gameId), conservando sus fechas. */
  async importEntries(entries: LibraryEntry[]): Promise<{ added: number; skipped: number }> {
    await this.ready();
    const have = new Set(this.entries.map((e) => e.gameId));
    const fresh = entries.filter((e) => !have.has(e.gameId));
    if (fresh.length) await this.commit([...this.entries, ...fresh]);
    return { added: fresh.length, skipped: entries.length - fresh.length };
  }

  async all(): Promise<LibraryEntry[]> {
    await this.ready();
    return [...this.entries];
  }
}

export class LocalSettingsRepository implements SettingsRepository {
  constructor(private readonly store: TextStore) {}

  async load() {
    const text = await this.store.load('settings');
    return text ? (JSON.parse(text) as Partial<Preferences>) : null;
  }

  async save(_uid: string, prefs: Preferences) {
    await this.store.save('settings', JSON.stringify(prefs));
  }
}
