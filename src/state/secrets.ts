import { useEffect, useState } from 'react';
import { secretGet, secretSet } from '../platform';

/**
 * Claves y credenciales de servicios externos, en el Administrador de credenciales de Windows
 * (servicio "playtrail"). Nunca en archivos ni en el código compilado.
 */
export type SecretName = 'rawg' | 'sgdb' | 'igdb_client_id' | 'igdb_client_secret' | 'igdb_token';

const EVENT = 'playtrail:secret';

export async function setSecret(name: SecretName, value: string | null) {
  await secretSet(name, value);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: name }));
}

export const getSecret = (name: SecretName) => secretGet(name);

/** undefined mientras se lee; null si no hay. */
export function useSecret(name: SecretName): string | null | undefined {
  const [value, setValue] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    const read = () =>
      secretGet(name).then(
        (v) => alive && setValue(v),
        () => alive && setValue(null),
      );
    const on = (e: Event) => {
      if ((e as CustomEvent).detail === name) void read();
    };
    void read();
    window.addEventListener(EVENT, on);
    return () => {
      alive = false;
      window.removeEventListener(EVENT, on);
    };
  }, [name]);
  return value;
}
