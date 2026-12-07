import { useEffect, useRef, useState } from 'react';
import type { GameMedia, MediaItem } from '../../catalog/media';
import { Icon } from './primitives';

/** Sonido de los tráileres: empiezan silenciados; si lo activas, se recuerda para los siguientes. */
let preferMuted = true;

const PREV = 'M15 6l-6 6 6 6';
const NEXT = 'M9 6l6 6-6 6';
const PLAY = 'M8 5.5v13l11-6.5z';
const EXPAND = 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5';

/** Tráiler en HLS (el formato de Steam). WebView2 no lo reproduce solo: se usa hls.js, que se carga al primer uso. */
function TrailerVideo({ item }: { item: Extract<MediaItem, { kind: 'video' }> }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.muted = preferMuted;
    const onVol = () => {
      preferMuted = v.muted;
    };
    v.addEventListener('volumechange', onVol);
    let destroy: (() => void) | null = null;
    let cancelled = false;
    if (item.mp4 && !item.hls) v.src = item.mp4;
    else if (item.hls)
      import('hls.js')
        .then(({ default: Hls }) => {
          if (cancelled) return;
          if (Hls.isSupported()) {
            // Sin worker: la CSP de la app no permite workers desde blob:.
            const hls = new Hls({ enableWorker: false, capLevelToPlayerSize: true });
            hls.on(Hls.Events.ERROR, (_e, data) => {
              if (data.fatal) setFailed(true);
            });
            hls.loadSource(item.hls!);
            hls.attachMedia(v);
            destroy = () => hls.destroy();
          } else if (v.canPlayType('application/vnd.apple.mpegurl')) v.src = item.hls!;
          else if (item.mp4) v.src = item.mp4;
          else setFailed(true);
        })
        .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      v.removeEventListener('volumechange', onVol);
      destroy?.();
      v.removeAttribute('src');
      v.load();
    };
  }, [item]);

  if (failed)
    return (
      <div className="mg-msg">
        <img src={item.thumb} alt="" />
        <span>No se pudo reproducir el tráiler.</span>
      </div>
    );
  return <video ref={ref} className="mg-video" controls autoPlay playsInline poster={item.thumb} aria-label={item.name} />;
}

const badge = (it: MediaItem) => (it.kind === 'image' ? 'Captura' : it.kind === 'youtube' ? `${it.name} · YouTube` : it.name || 'Tráiler');

/**
 * Galería al estilo de la tienda: el visor ocupa todo el alto disponible y debajo va la tira de
 * miniaturas. Teclas «,» y «.» para pasar de una a otra.
 */
export function MediaGallery({ media, loading, title }: { media: GameMedia | null; loading: boolean; title: string }) {
  const [index, setIndex] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const items = media?.items ?? [];
  const cur = items[Math.min(index, items.length - 1)];

  useEffect(() => setIndex(0), [media]);

  // Mantiene la miniatura activa a la vista.
  useEffect(() => {
    stripRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [index]);

  const go = (delta: number) => items.length && setIndex((i) => (i + delta + items.length) % items.length);

  useEffect(() => {
    if (items.length < 2) return;
    const on = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.ctrlKey || e.metaKey || e.altKey || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (document.querySelector('.scrim')) return;
      if (e.key === ',') go(-1);
      else if (e.key === '.') go(1);
      else return;
      e.preventDefault();
    };
    document.addEventListener('keydown', on);
    return () => document.removeEventListener('keydown', on);
  });

  if (!cur)
    return (
      <section className="mg" aria-label="Imágenes y vídeos">
        <div className={'mg-stage' + (loading ? ' skeleton' : '')}>{!loading && <span className="mg-none">Sin tráileres ni capturas</span>}</div>
      </section>
    );

  return (
    <section className="mg" aria-label="Imágenes y vídeos">
      <div className="mg-stage" ref={stageRef}>
        {cur.kind === 'video' && <TrailerVideo key={cur.id} item={cur} />}
        {cur.kind === 'image' && (
          <img
            key={cur.id}
            className="mg-img"
            src={cur.full}
            alt={`Captura de ${title}`}
            referrerPolicy="no-referrer"
            onDoubleClick={() => void stageRef.current?.requestFullscreen?.()}
          />
        )}
        {cur.kind === 'youtube' && (
          <a key={cur.id} className="mg-yt" href={cur.url} target="_blank" rel="noreferrer" aria-label={`Ver «${cur.name}» en YouTube`}>
            <img src={cur.thumb} alt="" referrerPolicy="no-referrer" />
            <span className="mg-bigplay">
              <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="currentColor" d={PLAY} />
              </svg>
            </span>
          </a>
        )}
        <span className="mg-badge">{badge(cur)}</span>
        {items.length > 1 && (
          <>
            <button type="button" className="mg-arrow prev" aria-label="Anterior" onClick={() => go(-1)}>
              <Icon d={PREV} size={18} width={2.2} />
            </button>
            <button type="button" className="mg-arrow next" aria-label="Siguiente" onClick={() => go(1)}>
              <Icon d={NEXT} size={18} width={2.2} />
            </button>
          </>
        )}
        {cur.kind !== 'video' && (
          <button type="button" className="mg-full" aria-label="Pantalla completa" onClick={() => void stageRef.current?.requestFullscreen?.()}>
            <Icon d={EXPAND} size={16} />
          </button>
        )}
      </div>
      {items.length > 1 && (
        <div className="mg-foot">
          <div className="mg-strip" ref={stripRef} role="group" aria-label="Galería">
            {items.map((it, i) => (
              <button
                key={it.id}
                type="button"
                className={'mg-thumb' + (i === index ? ' on' : '')}
                aria-pressed={i === index}
                aria-label={`${badge(it)} ${i + 1}`}
                onClick={() => setIndex(i)}
              >
                <img src={it.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" />
                {it.kind !== 'image' && (
                  <span className="mg-play">
                    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                      <path fill="currentColor" d={PLAY} />
                    </svg>
                  </span>
                )}
              </button>
            ))}
          </div>
          <span className="mg-pos">
            {index + 1} / {items.length}
          </span>
        </div>
      )}
    </section>
  );
}
