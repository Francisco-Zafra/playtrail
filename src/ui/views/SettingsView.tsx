import { useState } from 'react';
import { RawgCatalog, RawgError } from '../../catalog/rawg';
import { setRawgKey, useRawgKey } from '../../state/rawgKey';

type Check = { state: 'idle' } | { state: 'testing' } | { state: 'ok'; text: string } | { state: 'error'; text: string };

export function SettingsView() {
  const stored = useRawgKey();
  const [draft, setDraft] = useState(stored ?? '');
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
    if (await test(key)) setRawgKey(key);
  };

  const remove = () => {
    setRawgKey(null);
    setDraft('');
    setCheck({ state: 'ok', text: 'Clave eliminada. Las búsquedas usarán Wikidata.' });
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
          La clave se guarda solo en este navegador: no se sube a tu cuenta ni a ningún servidor de Playtrail. En otro dispositivo
          tendrás que introducirla de nuevo.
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
              <button type="button" className="ghost" onClick={remove}>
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
    </main>
  );
}
