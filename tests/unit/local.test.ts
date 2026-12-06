import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BackupFormatError, parseBackup, serializeBackup } from '../../src/data/libraryFile';
import { LocalLibraryRepository, type TextStore } from '../../src/data/localRepository';
import type { StoreName } from '../../src/platform';
import { entry } from './fixtures';

class MemStore implements TextStore {
  files = new Map<StoreName, string>();
  saves = 0;
  failLoad = false;
  async load(name: StoreName) {
    if (this.failLoad) throw new Error('disco');
    return this.files.get(name) ?? null;
  }
  async save(name: StoreName, contents: string) {
    this.saves++;
    this.files.set(name, contents);
  }
}

const T = Date.parse('2026-12-05T12:00:00Z');
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('repositorio local', () => {
  it('añade, modifica, borra y restaura guardando el archivo', async () => {
    const store = new MemStore();
    const repo = new LocalLibraryRepository(store, () => T);
    const seen: number[] = [];
    repo.subscribe('local', (l) => seen.push(l.length), () => {});
    await tick();
    const { createdAt: _c, updatedAt: _u, ...e } = entry();
    await repo.add('local', e);
    await expect(repo.add('local', e)).rejects.toThrow(/ya está/);
    await repo.update('local', e.gameId, { status: 'completed', rating: 5 });
    let saved = JSON.parse(store.files.get('library')!);
    expect(saved.entries[0]).toMatchObject({ status: 'completed', rating: 5, createdAt: T, updatedAt: T });

    const before = (await repo.all())[0];
    await repo.remove('local', e.gameId);
    expect(await repo.all()).toHaveLength(0);
    await repo.restore('local', before);
    saved = JSON.parse(store.files.get('library')!);
    expect(saved.entries).toHaveLength(1);
    expect(seen).toEqual([0, 1, 1, 0, 1]);
  });

  it('carga lo guardado en una sesión anterior', async () => {
    const store = new MemStore();
    store.files.set('library', JSON.stringify({ version: 1, entries: [entry(), { basura: true }] }));
    const repo = new LocalLibraryRepository(store);
    const got = await new Promise<number>((res) => repo.subscribe('local', (l) => res(l.length), () => {}));
    expect(got).toBe(1);
  });

  it('si no puede leer el archivo, no escribe encima', async () => {
    const store = new MemStore();
    store.failLoad = true;
    const repo = new LocalLibraryRepository(store);
    const err = await new Promise<Error>((res) => repo.subscribe('local', () => {}, res));
    expect(err.message).toMatch(/No se pudo leer/);
    const { createdAt: _c, updatedAt: _u, ...e } = entry();
    await expect(repo.add('local', e)).rejects.toThrow();
    expect(store.saves).toBe(0);
  });

  it('importa solo los juegos nuevos y conserva sus fechas', async () => {
    const store = new MemStore();
    const repo = new LocalLibraryRepository(store, () => T);
    await repo.importEntries([entry()]);
    const other = entry({ createdAt: Date.parse('2025-01-01T00:00:00Z') }, { id: 'rawg-1', title: 'Celeste' });
    const r = await repo.importEntries([entry(), other]);
    expect(r).toEqual({ added: 1, skipped: 1 });
    const all = await repo.all();
    expect(all.find((x) => x.gameId === 'rawg-1')?.createdAt).toBe(Date.parse('2025-01-01T00:00:00Z'));
  });
});

describe('copias de seguridad', () => {
  it('ida y vuelta con fechas ISO', () => {
    const e = entry({ status: 'playing', rating: 4 });
    const { entries, invalid } = parseBackup(serializeBackup([e]));
    expect(invalid).toBe(0);
    expect(entries[0]).toEqual(e);
  });

  it('rechaza archivos que no son copias', () => {
    expect(() => parseBackup('{')).toThrow(BackupFormatError);
    expect(() => parseBackup('{"format":"otra","entries":[]}')).toThrow(/no es una copia/);
    expect(() => parseBackup('{"format":"playtrail-library","version":9,"entries":[]}')).toThrow(/Versión/);
  });

  // Archivo de migración real de la versión web, si está en este equipo (solo lectura).
  const migration = 'C:/Users/User/Downloads/playtrail-2026-12-05.json';
  it.skipIf(!existsSync(migration))('lee el archivo exportado de la versión web', () => {
    const { entries, invalid } = parseBackup(readFileSync(migration, 'utf8'));
    expect(invalid).toBe(0);
    expect(entries.length).toBe(52);
  });
});
