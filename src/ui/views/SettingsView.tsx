import type * as React from 'react';
import { useEffect, useState } from 'react';
import { Igdb, IgdbError, mergeIgdbGame, type IgdbCatalog } from '../../catalog/igdb';
import { RawgCatalog, RawgError } from '../../catalog/rawg';
import { SgdbError, SteamGridDb } from '../../catalog/steamgriddb';
import { BackupFormatError, parseBackup, serializeBackup } from '../../data/libraryFile';
import type { LocalLibraryRepository } from '../../data/localRepository';
import type { CatalogGame, LibraryEntry } from '../../domain/types';
import { dataDirPath, isTauri, openDataDir, openTextFile, saveFile, storeSnapshot } from '../../platform';
import { setSecret, useSecret, type SecretName } from '../../state/secrets';
import { igdbTokenStore, type Services } from '../../state/services';

type Check = { state: 'idle' } | { state: 'testing' } | { state: 'ok'; text: string } | { state: 'error'; text: string };

interface Props {
  repo: LocalLibraryRepository;
  entries: LibraryEntry[];
  showToast(text: string, canUndo: boolean): void;
  services: Services;
  onEnrich(gameId: string, patch: Partial<CatalogGame>): Promise<void>;
}

const JSON_FILTER = { name: 'Copia de Playtrail', extensions: ['json'] };

const where = isTauri
  ? 'Se guarda en el Administrador de credenciales de Windows, no en archivos de Playtrail.'
  : 'Versión de navegador para desarrollo: se guarda en el almacenamiento local de este navegador.';

export function SettingsView(props: Props) {
  const { services, entries, onEnrich } = props;
  return (
    <main className="main page">
      <div className="titlerow">
        <h1>Ajustes</h1>
      </div>

      <section className="block" style={{ borderTop: 0, paddingTop: 0 }}>
        <h2 className="h2">Servicios</h2>
        <p className="prose">Playtrail funciona sin ninguno; cada uno añade algo. {where}</p>
        <div className="svc-list">
          <Credential
            title="IGDB"
            what="Catálogo principal: búsqueda, ficha (descripción, géneros, plataformas, desarrolladores), carátula y cuánto se tarda en completar cada juego (historia, normal y al 100 %). Usa una aplicación de Twitch."
            getUrl="https://dev.twitch.tv/console/apps/create"
            getLabel="Abrir consola de Twitch"
            steps={[
              'Inicia sesión en Twitch (pide tener activada la verificación en dos pasos).',
              'Registra una aplicación: un nombre único cualquiera, URL de redirección http://localhost, categoría «Application Integration» y tipo de cliente «Confidencial».',
              'En «Administrar», copia el Client ID y pulsa «Nuevo secreto» para obtener el Client Secret.',
            ]}
            fields={[
              { name: 'igdb_client_id', label: 'Client ID', secret: false },
              { name: 'igdb_client_secret', label: 'Client Secret', secret: true },
            ]}
            alsoRemove={['igdb_token']}
            test={async ([clientId, clientSecret]) => {
              try {
                await new Igdb({ clientId, clientSecret }, igdbTokenStore).test();
              } catch (e) {
                throw new Error(e instanceof IgdbError ? `${e.message}.` : 'No se pudo comprobar.');
              }
              return 'Conectado con IGDB. Las búsquedas usarán IGDB.';
            }}
          >
            {services.catalog.igdb && <IgdbRefresh catalog={services.catalog.igdb} entries={entries} onEnrich={onEnrich} />}
          </Credential>
          <Credential
            title="RAWG"
            what="Respaldo: se usa si IGDB no está configurado, falla o no encuentra el juego. Si tampoco hay RAWG, se busca en Wikidata."
            getUrl="https://rawg.io/apidocs"
            getLabel="Obtener clave gratuita"
            steps={['Crea una cuenta en RAWG y pulsa «Get API Key».', 'Copia la clave y pégala aquí.']}
            fields={[{ name: 'rawg', label: 'Clave de la API', secret: true }]}
            test={async ([key]) => {
              try {
                await new RawgCatalog(key).test();
              } catch (e) {
                throw new Error(e instanceof RawgError && (e.kind === 'key' || e.kind === 'network') ? 'RAWG no aceptó la clave o no está disponible.' : (e as Error).message);
              }
              return 'La clave funciona. RAWG queda como respaldo.';
            }}
          />
          <Credential
            title="SteamGridDB"
            what="Carátulas y logos hechos por la comunidad: elige carátula o logo desde la ficha de cada juego y completa los logos del mural."
            getUrl="https://www.steamgriddb.com/profile/preferences/api"
            getLabel="Obtener clave"
            steps={['Inicia sesión en SteamGridDB con tu cuenta de Steam.', 'En Preferencias → API, pulsa «Generate API Key».', 'Copia la clave y pégala aquí.']}
            fields={[{ name: 'sgdb', label: 'Clave de la API', secret: true }]}
            test={async ([key]) => {
              try {
                await new SteamGridDb(key).test();
              } catch (e) {
                throw new Error(e instanceof SgdbError ? `SteamGridDB: ${e.message}.` : 'No se pudo comprobar la clave.');
              }
              return 'La clave funciona.';
            }}
          />
        </div>
      </section>
      <DataSection {...props} />
    </main>
  );
}

interface Field {
  name: SecretName;
  label: string;
  secret: boolean;
}

function Credential({
  title,
  what,
  getUrl,
  getLabel,
  steps,
  fields,
  alsoRemove = [],
  test,
  children,
}: {
  title: string;
  what: string;
  getUrl: string;
  getLabel: string;
  steps: string[];
  fields: Field[];
  alsoRemove?: SecretName[];
  test(values: string[]): Promise<string>;
  children?: React.ReactNode;
}) {
  // fields es fijo para cada servicio, así que el número de hooks no cambia.
  const stored = fields.map((f) => useSecret(f.name));
  const loaded = stored.every((v) => v !== undefined);
  const configured = loaded && stored.every((v) => !!v);
  const [drafts, setDrafts] = useState<string[]>(fields.map(() => ''));
  const [show, setShow] = useState(false);
  const [open, setOpen] = useState(false);
  const [check, setCheck] = useState<Check>({ state: 'idle' });
  const storedKey = stored.join('\u0000');
  useEffect(() => setDrafts(stored.map((v) => v ?? '')), [storedKey]);

  const values = drafts.map((d) => d.trim());
  const complete = values.every(Boolean);
  const dirty = values.some((v, i) => v !== (stored[i] ?? ''));
  const id = (f: Field) => `cred-${f.name}`;

  const run = async (vals: string[], save: boolean) => {
    setCheck({ state: 'testing' });
    try {
      const text = await test(vals);
      if (save) for (const [i, f] of fields.entries()) await setSecret(f.name, vals[i]);
      setCheck({ state: 'ok', text });
    } catch (e) {
      setCheck({ state: 'error', text: (e as Error).message || 'No se pudo comprobar.' });
    }
  };

  const remove = async () => {
    try {
      for (const n of [...fields.map((f) => f.name), ...alsoRemove]) await setSecret(n, null);
      setCheck({ state: 'ok', text: 'Credenciales eliminadas.' });
    } catch (e) {
      setCheck({ state: 'error', text: `No se pudieron eliminar: ${(e as Error).message ?? e}` });
    }
  };

  const expanded = open || (loaded && !configured);

  return (
    <div className="svc">
      <div className="svc-head">
        <h3>{title}</h3>
        <span className={'svc-state' + (configured ? ' on' : '')}>{!loaded ? '…' : configured ? 'Conectado' : 'Sin configurar'}</span>
        <span className="grow" />
        {configured && (
          <button type="button" className="ghost" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? 'Ocultar' : 'Cambiar'}
          </button>
        )}
      </div>
      <p className="prose svc-what">{what}</p>
      {expanded && (
        <div className="stack svc-form">
          <ol className="svc-steps">
            {steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <div>
            <a className="secondary sm svc-get" href={getUrl} target="_blank" rel="noreferrer">
              {getLabel} ↗
            </a>
          </div>
          {fields.map((f, i) => (
            <div key={f.name} className="stack" style={{ gap: 4 }}>
              <label htmlFor={id(f)} className="flabel">
                {f.label}
              </label>
              <input
                id={id(f)}
                className="field"
                type={f.secret && !show ? 'password' : 'text'}
                value={drafts[i]}
                onChange={(e) => {
                  const v = e.target.value;
                  setDrafts((d) => d.map((x, j) => (j === i ? v : x)));
                  setCheck({ state: 'idle' });
                }}
                onKeyDown={(e) => e.key === 'Enter' && complete && dirty && void run(values, true)}
                autoComplete="off"
                spellCheck={false}
                maxLength={200}
              />
            </div>
          ))}
          <div className="btnrow">
            <button type="button" className="primary" disabled={!complete || !dirty || check.state === 'testing'} onClick={() => void run(values, true)}>
              {check.state === 'testing' ? 'Comprobando…' : 'Guardar y probar'}
            </button>
            {fields.some((f) => f.secret) && (
              <button type="button" className="secondary" onClick={() => setShow((s) => !s)} aria-pressed={show}>
                {show ? 'Ocultar' : 'Mostrar'}
              </button>
            )}
            {configured && !dirty && (
              <button type="button" className="secondary" disabled={check.state === 'testing'} onClick={() => void run(stored as string[], false)}>
                Probar
              </button>
            )}
            {configured && (
              <button type="button" className="ghost" onClick={() => void remove()}>
                Eliminar
              </button>
            )}
          </div>
        </div>
      )}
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
      {configured && children}
    </div>
  );
}

/**
 * Pasa a IGDB las fichas de los juegos que vienen de otras fuentes: descripción, géneros,
 * plataformas, desarrolladores y tiempos. Conserva carátula, logo y valoraciones. Antes guarda una
 * copia de la biblioteca en la carpeta de datos.
 */
function IgdbRefresh({ catalog, entries, onEnrich }: { catalog: IgdbCatalog; entries: LibraryEntry[]; onEnrich: Props['onEnrich'] }) {
  const [prog, setProg] = useState<{ done: number; total: number } | null>(null);
  const [msg, setMsg] = useState<{ error: boolean; text: string } | null>(null);
  const [tried, setTried] = useState<Set<string>>(() => new Set());
  const pending = entries.filter((e) => e.game.source !== 'igdb' && !tried.has(e.gameId));
  const igdb = catalog.client;

  const go = async () => {
    const todo = pending.slice();
    setMsg(null);
    let backup: string | null;
    try {
      const d = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      backup = await storeSnapshot('library', `antes-igdb-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`);
    } catch (e) {
      setMsg({ error: true, text: `No se pudo hacer la copia previa, no se ha cambiado nada: ${(e as Error).message ?? e}` });
      return;
    }
    let updated = 0;
    let notFound = 0;
    let failed = 0;
    setProg({ done: 0, total: todo.length });
    for (const [i, e] of todo.entries()) {
      setTried((t) => new Set(t).add(e.gameId));
      try {
        const id = await igdb.findGameId(e.game);
        const fresh = id ? await catalog.byId(id) : null;
        if (!id || !fresh) notFound++;
        else {
          const timeToBeat = await igdb.timeToBeat(id);
          await onEnrich(e.gameId, mergeIgdbGame(e.game, { ...fresh, timeToBeat }));
          updated++;
        }
      } catch (err) {
        failed++;
        if (err instanceof IgdbError && err.kind === 'credentials') {
          setProg(null);
          setMsg({ error: true, text: 'IGDB rechazó las credenciales; revisa el Client ID y el Client Secret.' });
          return;
        }
      }
      setProg({ done: i + 1, total: todo.length });
    }
    setProg(null);
    const parts = [`${updated} ${updated === 1 ? 'ficha actualizada' : 'fichas actualizadas'}`];
    if (notFound) parts.push(`${notFound} no encontrados en IGDB (se quedan como estaban)`);
    if (failed) parts.push(`${failed} con error`);
    setMsg({ error: false, text: parts.join(' · ') + '.' + (backup ? ` Copia previa: ${backup}.` : '') });
  };

  return (
    <div className="svc-extra">
      {pending.length > 0 || prog ? (
        <>
          <span className="hint">
            {pending.length} {pending.length === 1 ? 'juego tiene' : 'juegos tienen'} la ficha de otra fuente. Se conservan carátula, logo, estado y valoración;
            antes se guarda una copia de la biblioteca.
          </span>
          <button type="button" className="secondary sm" disabled={!!prog} onClick={() => void go()}>
            {prog ? `Actualizando desde IGDB… ${prog.done}/${prog.total}` : `Actualizar ${pending.length === 1 ? '1 ficha' : `${pending.length} fichas`} con IGDB`}
          </button>
        </>
      ) : (
        <span className="hint">Todas las fichas de tu biblioteca vienen de IGDB.</span>
      )}
      {msg && (
        <p className={'hint' + (msg.error ? ' error' : '')} role={msg.error ? 'alert' : 'status'} style={{ margin: 0 }}>
          {msg.text}
        </p>
      )}
    </div>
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
