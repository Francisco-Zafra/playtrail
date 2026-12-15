import { useEffect, useState } from 'react';

/**
 * Enrutado por hash (#/biblioteca): GitHub Pages solo sirve archivos estáticos, y con el hash
 * las recargas en rutas internas nunca dan 404.
 */
export const ROUTES = ['biblioteca', 'lanzamientos', 'descubrir', 'estadisticas', 'mural', 'ajustes'] as const;
export type Route = (typeof ROUTES)[number];

function parse(): Route {
  const h = window.location.hash.replace(/^#\/?/, '').split(/[/?]/)[0];
  return (ROUTES as readonly string[]).includes(h) ? (h as Route) : 'biblioteca';
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(parse);
  useEffect(() => {
    const on = () => {
      setRoute(parse());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
