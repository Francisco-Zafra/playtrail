import { useEffect, useState } from 'react';
import { RawgCatalog, RawgError } from '../../catalog/rawg';
import { BackupFormatError, parseBackup, serializeBackup } from '../../data/libraryFile';
import type { LocalLibraryRepository } from '../../data/localRepository';
import type { LibraryEntry } from '../../domain/types';
import { dataDirPath, isTauri, openDataDir, openTextFile, saveFile } from '../../platform';
import { setRawgKey, useRawgKey } from '../../state/rawgKey';

type Check = { state: 'idle' } | { state: 'testing' } | { state: 'ok'; text: string } | { state: 'error'; text: string };

interface Props {
  repo: LocalLibraryRepository;
  entries: LibraryEntry[];
  showToast(text: string, canUndo: boolean): void;
}

const JSON_FILTER = { name: 'Copia de Playtrail', extensions: ['json'] };

export function SettingsView({ repo, entries, showToast }: Props) {
  const stored = useRawgKey() ?? null;
  const [draft, setDraft] = useState('');
  useEffect(() => setDraft(stored ?? ''), [stored]);
  const [show, setShow] = useState(false);
  const [check, setCheck] = useState<Check>({ state: 'idle' });

  const test = async (key: string) => {
    setCheck({ state: 'testing' });
    try {
      await new RawgCatalog(key).test();
      setCheck({ state: 'ok', text: 'La clave funciona. Las búsquedas usarán RAWG.' });
      return true;
    } catch (e) {
      const text =
        e instanceof RawgError && (e.kind === 'key' || e.kind === 'network')
          ? 'RAWG no aceptó la clave o no está disponible. Comprueba que la has copiado entera.'
          : (e as Error).message || 'No se pudo comprobar la clave.';
      setCheck({ state: 'error', text });
      return false;
    }
  };

  const save = async () => {
    const key = draft.trim();
    if (!key) return;
    if (!(await test(key))) return;
    try {
      await setRawgKey(key);
    } catch (e) {
      setCheck({ state: 'error', text: `La clave funciona pero no se pudo guardar: ${(e as Error).message ?? e}` });
    }
  };

  const remove = async () => {
    try {
      await setRawgKey(null);
      setDraft('');
      setCheck({ state: 'ok', text: 'Clave eliminada. Las búsquedas usarán Wikidata.' });
    } catch (e) {
      setCheck({ state: 'error', text: `No se pudo eliminar la clave: ${(e as Error).message ?? e}` });
    }
  };

  const dirty = draft.trim() !== (stored ?? '');

  return (
    <main className="main page">
      <div className="titlerow">
        <h1>Ajustes</h1>
      </div>
      <section className="block" style={{ borderTop: 0, paddingTop: 0 }}>
        <h2 className="h2">Catálogo de juegos</h2>
        <p className="prose">
          Playtrail busca los juegos en <a href="https://rawg.io/" target="_blank" rel="noreferrer">RAWG</a>, que da carátulas,
          géneros, etiquetas, plataformas, descripción y desarrolladores. Necesita una clave gratuita que puedes obtener en{' '}
          <a href="https://rawg.io/apidocs" target="_blank" rel="noreferrer">rawg.io/apidocs</a>. Sin clave, o si RAWG falla, se usa
          Wikidata.
        </p>
        <p className="prose">
          {isTauri
            ? 'La clave se guarda en el Administrador de credenciales de Windows, no en archivos de Playtrail.'
            : 'Versión de navegador para desarrollo: la clave se guarda en el almacenamiento local de este navegador.'}
        </p>
        <div className="stack" style={{ maxWidth: 520 }}>
          <label htmlFor="rawg-key" className="flabel">
            Clave de la API de RAWG {stored && <span className="opt-note">· guardada</span>}
          </label>
          <div className="btnrow" style={{ flexWrap: 'nowrap' }}>
            <input
              id="rawg-key"
              className="field"
              type={show ? 'text' : 'password'}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setCheck({ state: 'idle' });
              }}
              onKeyDown={(e) => e.key === 'Enter' && void save()}
              autoComplete="off"
              spellCheck={false}
              maxLength={100}
              style={{ flex: 1, minWidth: 0 }}
            />
            <button type="button" className="secondary sm" onClick={() => setShow((s) => !s)} aria-pressed={show}>
              {show ? 'Ocultar' : 'Mostrar'}
            </button>
          </div>
          <div className="btnrow">
            <button type="button" className="primary" disabled={!draft.trim() || check.state === 'testing' || !dirty} onClick={() => void save()}>
              {check.state === 'testing' ? 'Comprobando…' : 'Guardar y probar'}
            </button>
            {stored && !dirty && (
              <button type="button" className="secondary" disabled={check.state === 'testing'} onClick={() => void test(stored)}>
                Probar
              </button>
            )}
            {stored && (
              <button type="button" className="ghost" onClick={() => void remove()}>
                Eliminar clave
              </button>
            )}
          </div>
          {check.state === 'ok' && (
            <p className="hint" role="status" style={{ margin: 0 }}>
              {check.text}
            </p>
          )}
          {check.state === 'error' && (
            <p className="hint error" role="alert" style={{ margin: 0 }}>
              {check.text}
            </p>
          )}
        </div>
      </section>
      <DataSection repo={repo} entries={entries} showToast={showToast} />
    </main>
  );
}

function DataSection({ repo, entries, showToast }: Props) {
  const [dir, setDir] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ error: boolean; text: string } | null>(null);
  useEffect(() => {
    dataDirPath().then(setDir, () => setDir(null));
  }, []);

  const run = async (fn: () => Promise<string | null>) => {
    setBusy(true);
    setMsg(null);
    try {
      const text = await fn();
      if (text) setMsg({ error: false, text });
    } catch (e) {
      setMsg({ error: true, text: e instanceof BackupFormatError ? e.message : `Error: ${(e as Error).message ?? e}` });
    } finally {
      setBusy(false);
    }
  };

  const importBackup = () =>
    run(async () => {
      const text = await openTextFile(JSON_FILTER);
      if (text == null) return null;
      const { entries: list, invalid } = parseBackup(text);
      const { added, skipped } = await repo.importEntries(list);
      const parts = [`${added} ${added === 1 ? 'juego añadido' : 'juegos añadidos'}`];
      if (skipped) parts.push(`${skipped} ya estaban`);
      if (invalid) parts.push(`${invalid} no válidos`);
      if (added) showToast(`Copia importada: ${added} ${added === 1 ? 'juego' : 'juegos'}`, false);
      return parts.join(' · ') + '.';
    });

  const exportBackup = () =>
    run(async () => {
      const ok = await saveFile(`playtrail-${new Date().toISOString().slice(0, 10)}.json`, JSON_FILTER, serializeBackup(entries));
      return ok ? `Copia guardada (${entries.length} juegos).` : null;
    });

  return (
    <section className="block">
      <h2 className="h2">Datos</h2>
      <p className="prose">
        Tu biblioteca se guarda en este equipo{dir ? ':' : '.'} {dir && <code style={{ wordBreak: 'break-all' }}>{dir}</code>}
        {dir && '. '}Cada vez que cambia se conserva la versión anterior como library.bak.json.
      </p>
      <p className="prose">Importar añade los juegos de una copia que aún no tengas; no modifica los que ya están.</p>
      <div className="btnrow">
        <button type="button" className="secondary" disabled={busy} onClick={() => void importBackup()}>
          Importar copia…
        </button>
        <button type="button" className="secondary" disabled={busy || !entries.length} onClick={() => void exportBackup()}>
          Exportar copia…
        </button>
        {dir && (
          <button type="button" className="ghost" onClick={() => void openDataDir().catch((e) => setMsg({ error: true, text: String(e) }))}>
            Abrir carpeta
          </button>
        )}
      </div>
      {msg && (
        <p className={'hint' + (msg.error ? ' error' : '')} role={msg.error ? 'alert' : 'status'} style={{ marginTop: 10 }}>
          {msg.text}
        </p>
      )}
    </section>
  );
}
