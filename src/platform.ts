import { invoke } from '@tauri-apps/api/core';
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';
import { fetch as tauriFetch } from '@tauri-apps/plugin-http';
import { openPath, openUrl } from '@tauri-apps/plugin-opener';

/**
 * Puente con la parte nativa. En la app de escritorio (Tauri) los datos van a archivos JSON
 * locales, las claves al Administrador de credenciales de Windows y las peticiones salen por el
 * plugin HTTP (sin CORS). En un navegador (`npm run dev:web`, pruebas) se usan equivalentes web
 * para poder desarrollar la interfaz sin la parte nativa.
 */
export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export type StoreName = 'library' | 'settings' | 'discovery';

const lsGet = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const lsSet = (k: string, v: string | null) => {
  try {
    if (v == null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    /* almacenamiento bloqueado */
  }
};

export async function storeLoad(name: StoreName): Promise<string | null> {
  if (isTauri) return (await invoke<string | null>('store_load', { name })) ?? null;
  return lsGet(`playtrail:store:${name}`);
}

export async function storeSave(name: StoreName, contents: string): Promise<void> {
  if (isTauri) return invoke('store_save', { name, contents });
  lsSet(`playtrail:store:${name}`, contents);
}

/** Copia de seguridad del almacén con una etiqueta (p. ej. antes de un cambio masivo). */
export async function storeSnapshot(name: StoreName, label: string): Promise<string | null> {
  if (isTauri) return (await invoke<string | null>('store_snapshot', { name, label })) ?? null;
  const cur = lsGet(`playtrail:store:${name}`);
  if (cur == null) return null;
  lsSet(`playtrail:store:${name}-${label}`, cur);
  return `${name}-${label}`;
}

/** Claves de API. Nombres en minúsculas y guiones bajos (p. ej. "rawg"). */
export async function secretGet(name: string): Promise<string | null> {
  if (isTauri) return (await invoke<string | null>('secret_get', { name })) ?? null;
  return lsGet(`playtrail:secret:${name}`);
}

export async function secretSet(name: string, value: string | null): Promise<void> {
  const v = value?.trim() || null;
  if (isTauri) return v ? invoke('secret_set', { name, value: v }) : invoke('secret_delete', { name });
  lsSet(`playtrail:secret:${name}`, v);
}

/** fetch para APIs externas. Se resuelve en cada llamada para que las pruebas puedan sustituirlo. */
export function httpFetch(input: string | URL, init?: RequestInit): Promise<Response> {
  if (isTauri) return tauriFetch(input, init);
  return globalThis.fetch(input, init);
}

export async function openExternal(url: string): Promise<void> {
  if (!/^https?:\/\//i.test(url)) return;
  if (isTauri) return openUrl(url);
  window.open(url, '_blank', 'noopener,noreferrer');
}

export async function dataDirPath(): Promise<string | null> {
  return isTauri ? invoke<string>('data_dir_path') : null;
}

export async function openDataDir(): Promise<void> {
  const dir = await dataDirPath();
  if (dir) await openPath(dir);
}

export interface FileFilter {
  name: string;
  extensions: string[];
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Pide dónde guardar y escribe el archivo. Devuelve false si el usuario cancela. */
export async function saveFile(suggestedName: string, filter: FileFilter, data: Uint8Array | string): Promise<boolean> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  if (isTauri) {
    const path = await saveDialog({ defaultPath: suggestedName, filters: [filter] });
    if (!path) return false;
    await invoke('file_write', { path, base64: toBase64(bytes) });
    return true;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart]));
  a.download = suggestedName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return true;
}

/** Pide un archivo de texto y devuelve su contenido, o null si el usuario cancela. */
export async function openTextFile(filter: FileFilter): Promise<string | null> {
  if (isTauri) {
    const path = await openDialog({ multiple: false, directory: false, filters: [filter] });
    if (!path || Array.isArray(path)) return null;
    return invoke<string>('file_read_text', { path });
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = filter.extensions.map((e) => '.' + e).join(',');
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      f.text().then(resolve, () => resolve(null));
    };
    input.click();
  });
}

/**
 * En la app de escritorio los enlaces con target="_blank" no abren nada por sí solos: se pasan
 * al navegador del sistema. Devuelve la función para quitar el manejador.
 */
export function routeExternalLinks(): () => void {
  if (!isTauri) return () => {};
  const on = (e: MouseEvent) => {
    if (e.defaultPrevented || (e.type === 'auxclick' && e.button !== 1)) return;
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a || !/^https?:/i.test(a.href)) return;
    if (a.target !== '_blank' && a.origin === window.location.origin) return;
    e.preventDefault();
    void openExternal(a.href);
  };
  document.addEventListener('click', on);
  document.addEventListener('auxclick', on);
  return () => {
    document.removeEventListener('click', on);
    document.removeEventListener('auxclick', on);
  };
}
