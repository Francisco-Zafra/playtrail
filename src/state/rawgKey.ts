import { useEffect, useState } from 'react';
import { secretGet, secretSet } from '../platform';

/**
 * Clave de la API de RAWG: en el Administrador de credenciales de Windows (servicio
 * "playtrail", nombre "rawg"). No se guarda en archivos ni en el código compilado.
 */
const NAME = 'rawg';
const EVENT = 'playtrail:rawg-key';

export async function setRawgKey(value: string | null) {
  await secretSet(NAME, value);
  window.dispatchEvent(new Event(EVENT));
}

/** undefined mientras se lee la clave; null si no hay. */
export function useRawgKey(): string | null | undefined {
  const [key, setKey] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    const read = () =>
      secretGet(NAME).then(
        (k) => alive && setKey(k),
        () => alive && setKey(null),
      );
    void read();
    window.addEventListener(EVENT, read);
    return () => {
      alive = false;
      window.removeEventListener(EVENT, read);
    };
  }, []);
  return key;
}
