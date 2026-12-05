import { useEffect, useState } from 'react';

/**
 * Clave de la API de RAWG: solo en el almacenamiento local de este navegador. No se envía a
 * Firestore, no está en el repositorio ni en el código compilado.
 */
const KEY = 'playtrail:rawgApiKey';
const EVENT = 'playtrail:rawg-key';

export function getRawgKey(): string | null {
  try {
    return localStorage.getItem(KEY) || null;
  } catch {
    return null;
  }
}

export function setRawgKey(value: string | null) {
  try {
    if (value && value.trim()) localStorage.setItem(KEY, value.trim());
    else localStorage.removeItem(KEY);
  } catch {
    /* almacenamiento bloqueado */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function useRawgKey(): string | null {
  const [key, setKey] = useState(getRawgKey);
  useEffect(() => {
    const on = () => setKey(getRawgKey());
    window.addEventListener(EVENT, on);
    window.addEventListener('storage', on); // cambios desde otra pestaña
    return () => {
      window.removeEventListener(EVENT, on);
      window.removeEventListener('storage', on);
    };
  }, []);
  return key;
}
