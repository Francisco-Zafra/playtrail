/** Resumen de reseñas de Steam (todos los idiomas, cualquier compra). */
export interface SteamReviews {
  total: number;
  positive: number;
  /** Momento de la consulta (ISO). */
  fetchedAt: string;
}

/** Porcentaje de reseñas positivas, redondeado. */
export const positivePct = (r: SteamReviews) => (r.total ? Math.round((r.positive / r.total) * 100) : 0);

/**
 * Etiqueta de Steam en español a partir del porcentaje y el número de reseñas (mismos cortes que
 * la tienda). null si hay menos de 10 reseñas (Steam no da valoración).
 */
export function steamLabel(r: SteamReviews): string | null {
  const n = r.total;
  if (n < 10) return null;
  const p = (r.positive / n) * 100;
  if (p >= 80) return p >= 95 && n >= 500 ? 'Extremadamente positivas' : n >= 50 ? 'Muy positivas' : 'Positivas';
  if (p >= 70) return 'Mayormente positivas';
  if (p >= 40) return 'Variadas';
  if (p >= 20) return 'Mayormente negativas';
  return n >= 500 ? 'Extremadamente negativas' : n >= 50 ? 'Muy negativas' : 'Negativas';
}
