import type { SteamReviews } from '../domain/steam';
import { httpFetch } from '../platform';

/**
 * Reseñas de Steam de un juego, sin clave:
 * 1. El resumen oficial de la tienda (appreviews). Desde algunas redes Steam lo redirige a la
 *    portada; si responde algo que no es JSON, no se vuelve a intentar en esta sesión.
 * 2. SteamSpy (API pública): cuenta las reseñas positivas y negativas de Steam. Admite una
 *    petición por segundo.
 */
const APPREVIEWS = 'https://store.steampowered.com/appreviews/';
const STEAMSPY = 'https://steamspy.com/api.php?request=appdetails&appid=';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let appreviewsWorks = true;
let last = 0;
let queue: Promise<unknown> = Promise.resolve();

export function parseSteamReviews(body: unknown, now = new Date()): SteamReviews | null {
  const b = body as { success?: unknown; query_summary?: { total_reviews?: unknown; total_positive?: unknown } } | null;
  const q = b?.query_summary;
  if (!b || b.success !== 1 || !q || typeof q.total_reviews !== 'number' || typeof q.total_positive !== 'number') return null;
  return { total: q.total_reviews, positive: Math.min(q.total_positive, q.total_reviews), fetchedAt: now.toISOString() };
}

export function parseSteamSpy(body: unknown, now = new Date()): SteamReviews | null {
  const b = body as { positive?: unknown; negative?: unknown; name?: unknown } | null;
  if (!b || typeof b.positive !== 'number' || typeof b.negative !== 'number') return null;
  // SteamSpy responde a un AppID desconocido con todo a cero y sin nombre.
  if (!b.name && b.positive === 0 && b.negative === 0) return null;
  return { total: b.positive + b.negative, positive: b.positive, fetchedAt: now.toISOString() };
}

async function json(url: string, signal?: AbortSignal): Promise<unknown> {
  const res = await httpFetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  return JSON.parse(text);
}

/** null = no hay datos de ese AppID. Las peticiones van en serie y espaciadas. */
export function fetchSteamReviews(appId: string, signal?: AbortSignal): Promise<SteamReviews | null> {
  if (!/^\d+$/.test(appId)) return Promise.resolve(null);
  const run = async () => {
    signal?.throwIfAborted();
    const gap = last + (appreviewsWorks ? 350 : 1050) - Date.now();
    if (gap > 0) await wait(gap);
    signal?.throwIfAborted();
    last = Date.now();
    if (appreviewsWorks) {
      try {
        return parseSteamReviews(await json(`${APPREVIEWS}${appId}?json=1&language=all&purchase_type=all&num_per_page=0&filter=summary`, signal));
      } catch (e) {
        if ((e as Error).name === 'AbortError') throw e;
        appreviewsWorks = false;
        await wait(Math.max(0, last + 1050 - Date.now()));
        last = Date.now();
      }
    }
    return parseSteamSpy(await json(`${STEAMSPY}${appId}`, signal));
  };
  const p = queue.then(run, run);
  queue = p.catch(() => {});
  return p;
}
