import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import type { PaletteId, ThemePref } from '../../domain/types';
import { PALETTES, PALETTE_ORDER } from '../theme';
import { Chevron, I, Icon, Logo } from './primitives';
import type { Route } from '../router';

interface Props {
  route: Route;
  user: User;
  query: string;
  setQuery(q: string): void;
  theme: ThemePref;
  setTheme(t: ThemePref): void;
  palette: PaletteId;
  setPalette(p: PaletteId): void;
  dark: boolean;
  onAdd(): void;
  onSignOut(): void;
  /** TEMPORAL: descarga de la biblioteca para migrarla a la app de escritorio. */
  onExport(): void;
}

function useOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);
  return ref;
}

export function Header({ route, user, query, setQuery, theme, setTheme, palette, setPalette, dark, onAdd, onSignOut, onExport }: Props) {
  const [palOpen, setPalOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const palRef = useOutside(palOpen, () => setPalOpen(false));
  const userRef = useOutside(userOpen, () => setUserOpen(false));
  const P = PALETTES[palette];

  const nav = (r: Route, label: string, extra?: string) => (
    <a href={`#/${r}`} className={'nav' + (route === r ? ' on' : '')} aria-current={route === r ? 'page' : undefined}>
      {label}
      {extra && <span className="soon">{extra}</span>}
    </a>
  );

  const initials = (user.displayName || user.email || '?').trim().charAt(0).toUpperCase();

  return (
    <header className="header">
      <a href="#/biblioteca" className="brand" aria-label="Playtrail, inicio">
        <Logo />
        <span>Playtrail</span>
      </a>
      <nav aria-label="Principal" className="navs">
        {nav('biblioteca', 'Biblioteca')}
        {nav('descubrir', 'Descubrir')}
        {nav('estadisticas', 'Estadísticas')}
        {nav('mural', 'Mural')}
      </nav>
      <div className="spacer" />
      {route === 'biblioteca' && (
        <div className="searchwrap">
          <Icon d={I.search} />
          <label htmlFor="lib-q" className="sr">
            Buscar en tu biblioteca
          </label>
          <input
            id="lib-q"
            className="search"
            type="search"
            placeholder="Buscar en tu biblioteca"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setQuery('');
              }
            }}
            autoComplete="off"
          />
          {query.trim() && (
            <button type="button" className="iconbtn clearbtn" aria-label="Borrar búsqueda" onClick={() => setQuery('')}>
              <Icon d={I.close} size={14} />
            </button>
          )}
        </div>
      )}
      <div role="group" aria-label="Tema" className="themegroup">
        {(
          [
            ['system', 'Tema del sistema', I.system],
            ['light', 'Tema claro', I.light],
            ['dark', 'Tema oscuro', I.dark],
          ] as [ThemePref, string, string][]
        ).map(([id, label, icon]) => (
          <button key={id} type="button" className={'iconbtn' + (theme === id ? ' on' : '')} aria-label={label} title={label} aria-pressed={theme === id} onClick={() => setTheme(id)}>
            <Icon d={icon} width={1.8} />
          </button>
        ))}
      </div>
      <div className="palwrap" ref={palRef}>
        <button
          type="button"
          className="iconbtn palbtn"
          aria-label={`Paleta de colores: ${P.name}`}
          title="Paleta de colores"
          aria-haspopup="menu"
          aria-expanded={palOpen}
          onClick={() => setPalOpen(!palOpen)}
        >
          <span className="paldot" aria-hidden="true" />
          <Chevron />
        </button>
        {palOpen && (
          <div className="pop menu" role="menu" aria-label="Paleta de colores">
            <div className="menu-label">Paleta</div>
            {PALETTE_ORDER.map((id) => {
              const x = dark ? PALETTES[id].dark : PALETTES[id].light;
              return (
                <button
                  key={id}
                  type="button"
                  className="row"
                  role="menuitemradio"
                  aria-checked={palette === id}
                  onClick={() => {
                    setPalette(id);
                    setPalOpen(false);
                  }}
                >
                  <span className="swatches" aria-hidden="true">
                    <span style={{ background: x.bg, boxShadow: `0 0 0 1px ${x.line}` }} />
                    <span style={{ background: x.accent }} />
                    <span style={{ background: x.star }} />
                  </span>
                  <span className="grow">{PALETTES[id].name}</span>
                  {palette === id && <Icon d={I.check} size={15} width={2.2} style={{ color: 'var(--accentink)' }} />}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <button type="button" className="primary" onClick={onAdd}>
        <Icon d={I.plus} />
        Añadir juego
      </button>
      <div className="palwrap" ref={userRef} style={{ marginLeft: -12 }}>
        <button type="button" className="iconbtn userbtn" aria-label="Cuenta" aria-haspopup="menu" aria-expanded={userOpen} onClick={() => setUserOpen(!userOpen)}>
          <span className="avatar" aria-hidden="true">
            {user.photoURL ? <img src={user.photoURL} alt="" referrerPolicy="no-referrer" /> : initials}
          </span>
        </button>
        {userOpen && (
          <div className="pop menu" role="menu" aria-label="Cuenta">
            <div className="who">{user.displayName || user.email}</div>
            <a className="row" role="menuitem" href="#/ajustes" onClick={() => setUserOpen(false)} style={{ textDecoration: 'none' }}>
              Ajustes
            </a>
            <div className="menu-sep" />
            <button
              type="button"
              className="row"
              role="menuitem"
              onClick={() => {
                setUserOpen(false);
                onExport();
              }}
            >
              Descargar mis datos (migración)
            </button>
            <button type="button" className="row" role="menuitem" onClick={onSignOut}>
              Cerrar sesión
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
