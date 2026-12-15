import type * as React from 'react';
import { useState } from 'react';
import type { CatalogGame, Rating } from '../../domain/types';
import { rawgResized } from '../../catalog/rawg';
import { generatedCover, type Palette } from '../theme';
import logoFlag from '../assets/logo-flag.png';
import logoOutline from '../assets/logo-outline.png';
import logoShape from '../assets/logo-shape.png';

const STAR_PATH = 'M12 3.6l2.5 5.3 5.8.7-4.3 4 1.1 5.8L12 16.6l-5.1 2.8 1.1-5.8-4.3-4 5.8-.7z';

export function Icon({ d, size = 16, width = 2, className, style }: { d: string; size?: number; width?: number; className?: string; style?: React.CSSProperties }) {
  return (
    <svg className={className} style={style} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export const I = {
  search: 'M11 4.5a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13zM20 20l-4.2-4.2',
  close: 'M7 7l10 10M17 7L7 17',
  plus: 'M12 5v14M5 12h14',
  chevron: 'M6 9l6 6 6-6',
  check: 'M5.5 12.5l4 4 9-9.5',
  trash: 'M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12',
  system: 'M4 5h16v11H4zM9 20h6M12 16v4',
  light: 'M12 8.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7zM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4',
  info: 'M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17zM12 11v5.5M12 7.6v.4',
  two: 'M9 5.5a3 3 0 1 0 0 6a3 3 0 1 0 0-6zM3.5 19a5.5 5.5 0 0 1 11 0M15.5 5.8a2.8 2.8 0 0 1 0 5.4M17.3 14.2a5.3 5.3 0 0 1 3.2 4.8',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  dark: 'M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10z',
};

/**
 * Logo de Playtrail. La «P» toma el color del texto (se ve en tema claro y oscuro), la bandera
 * conserva su morado y su contorno va en el color del fondo para separarla de la P. Las capas son
 * máscaras sacadas de src-tauri/icons/logo-transparent.png.
 */
export const LOGO_FLAG = '#C6A3F0';
export const LOGO_LAYERS = { shape: logoShape, flag: logoFlag, outline: logoOutline };

/** `outline`: color del contorno de la bandera (por defecto el fondo de la app). */
export function Logo({ size = 26, outline = 'var(--bg)' }: { size?: number; outline?: string }) {
  const layer = (src: string, background: string): React.CSSProperties => ({
    background,
    maskImage: `url(${src})`,
    WebkitMaskImage: `url(${src})`,
  });
  return (
    <span className="brandmark" aria-hidden="true" style={{ width: size, height: size }}>
      <span style={layer(logoShape, 'currentColor')} />
      <span style={layer(logoFlag, LOGO_FLAG)} />
      <span style={layer(logoOutline, outline)} />
    </span>
  );
}

/** Icono sencillo de Steam (enlace a la tienda). */
export function SteamIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9.5" />
      <circle cx="15" cy="9.5" r="2.6" />
      <circle cx="9" cy="15.2" r="1.9" />
      <path d="M10.5 14l2.6-2.6M2.8 13.6l4.6 1.9" />
    </svg>
  );
}

export function Chevron() {
  return <Icon d={I.chevron} size={12} width={2.2} />;
}

/**
 * Carátula: la imagen real si existe y carga; si no, la carátula abstracta del diseño con el título.
 */
/**
 * Carátula: la vertical de Steam si hay AppID; si no, la imagen de RAWG recortada a 2:3
 * (object-fit: cover); si nada carga, la portada generada con el título.
 */
export function CoverArt(props: { game: CatalogGame; palette: Palette; showTitle?: boolean }) {
  const sources = [props.game.coverUrl, rawgResized(props.game.backdropUrl) ?? props.game.backdropUrl].filter((u): u is string => !!u);
  // Si cambian las fuentes (p. ej. al completar la ficha) se reinicia el estado de carga.
  return <CoverImg key={sources.join('|')} {...props} sources={sources} />;
}

function CoverImg({ game, palette, showTitle = true, sources }: { game: CatalogGame; palette: Palette; showTitle?: boolean; sources: string[] }) {
  const [failed, setFailed] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const gc = generatedCover(game.id, palette.cover);
  const src = sources[failed] ?? null;
  return (
    <>
      <span className="shape" style={gc.s1} />
      <span className="shape" style={gc.s2} />
      {showTitle && !(src && loaded) && (
        <span className="ctitle" style={{ color: gc.ink }}>
          {game.title}
        </span>
      )}
      {src && (
        <img
          key={src}
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={() => {
            setLoaded(false);
            setFailed((f) => f + 1);
          }}
          style={{ opacity: loaded ? 1 : 0, transition: 'opacity .2s' }}
        />
      )}
    </>
  );
}

export function coverBg(game: CatalogGame, palette: Palette) {
  return generatedCover(game.id, palette.cover).bg;
}

export function Stars({
  value,
  onSet,
  size = 13,
  large,
  labelledBy,
  label,
}: {
  value: Rating | null;
  /** Sin onSet, las estrellas son solo de lectura. */
  onSet?: (n: Rating) => void;
  size?: number;
  large?: boolean;
  labelledBy?: string;
  label?: string;
}) {
  if (!onSet)
    return (
      <span className="rostars" role="img" aria-label={label ?? (value ? `${value} de 5` : 'Sin valorar')}>
        {([1, 2, 3, 4, 5] as Rating[]).map((n) => (
          <span key={n} className={value != null && n <= value ? 'on' : ''}>
            <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
              <path fill="currentColor" d={STAR_PATH} />
            </svg>
          </span>
        ))}
      </span>
    );
  return (
    <span className={'stars' + (large ? ' lg' : '')} role="group" aria-labelledby={labelledBy} aria-label={label}>
      {([5, 4, 3, 2, 1] as Rating[]).map((n) => (
        <button
          key={n}
          type="button"
          className={'star' + (value != null && n <= value ? ' on' : '')}
          onClick={() => onSet(n)}
          aria-label={`Valorar con ${n} ${n === 1 ? 'estrella' : 'estrellas'}`}
          aria-pressed={value === n}
        >
          <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
            <path fill="currentColor" d={STAR_PATH} />
          </svg>
        </button>
      ))}
    </span>
  );
}
