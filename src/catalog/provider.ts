import type { CatalogGame } from '../domain/types';

/**
 * Proveedor de catálogo desacoplado. La interfaz no sabe de dónde vienen los datos: hoy Wikidata,
 * mañana otro (RAWG, un catálogo estático generado por n8n…) sin tocar los componentes.
 */
export interface CatalogProvider {
  readonly id: string;
  /** Nombre visible para la atribución de datos. */
  readonly attribution: { label: string; url: string };
  search(query: string, signal?: AbortSignal): Promise<CatalogGame[]>;
}

export class CatalogUnavailableError extends Error {}
