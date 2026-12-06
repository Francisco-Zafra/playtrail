import { useMemo } from 'react';
import { Igdb, type StoredToken, type TokenStore } from '../catalog/igdb';
import { CatalogService } from '../catalog/service';
import { SteamGridDb } from '../catalog/steamgriddb';
import { getSecret, setSecret, useSecret } from './secrets';

export interface Services {
  catalog: CatalogService;
  /** null si no hay clave configurada. */
  sgdb: SteamGridDb | null;
  igdb: Igdb | null;
}

export const igdbTokenStore: TokenStore = {
  async load() {
    const raw = await getSecret('igdb_token');
    if (!raw) return null;
    try {
      const t = JSON.parse(raw) as StoredToken;
      return typeof t.token === 'string' && typeof t.expiresAt === 'number' ? t : null;
    } catch {
      return null;
    }
  },
  // Sin aviso a la interfaz: el token no se muestra en ningún sitio.
  save: (t) => setSecret('igdb_token', t ? JSON.stringify(t) : null),
};

/** Servicios externos según las credenciales guardadas; se rehacen cuando cambian. */
export function useServices(): Services {
  const rawg = useSecret('rawg');
  const sgdbKey = useSecret('sgdb');
  const clientId = useSecret('igdb_client_id');
  const clientSecret = useSecret('igdb_client_secret');
  const sgdb = useMemo(() => (sgdbKey ? new SteamGridDb(sgdbKey) : null), [sgdbKey]);
  const igdb = useMemo(() => (clientId && clientSecret ? new Igdb({ clientId, clientSecret }, igdbTokenStore) : null), [clientId, clientSecret]);
  const catalog = useMemo(() => new CatalogService(rawg ?? null, igdb), [rawg, igdb]);
  return useMemo(() => ({ catalog, sgdb, igdb }), [catalog, sgdb, igdb]);
}
