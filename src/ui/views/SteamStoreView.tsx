import { useEffect, useMemo, useRef, useState } from 'react';
import type { IgdbQuery } from '../../catalog/discovery';
import { steamStoreUrl } from '../../catalog/links';
import { loadSteamMedia, type GameMedia } from '../../catalog/media';
import { gameFromSteam, loadStoreFront, type StoreFront, type StoreItem } from '../../catalog/steamStore';
import { placeName } from '../../domain/releases';
import type { LibraryEntry } from '../../domain/types';
import { MediaGallery } from '../components/MediaGallery';
import { I, Icon } from '../components/primitives';

type NewEntry = Omit<LibraryEntry, 'createdAt' | 'updatedAt'>;

interface Props {
  entries: LibraryEntry[];
  igdb: IgdbQuery | null;
  onAdd: (entry: NewEntry, text: string) => Promise<void>;
}

type ListTab = 'popularNew' | 'topSellers' | 'upcoming';
const LIST_TABS: { key: ListTab; label: string }[] = [
  { key: 'popularNew', label: 'Novedades populares' },
  { key: 'topSellers', label: 'Lo más vendido' },
  { key: 'upcoming', label: 'Próximos lanzamientos populares' },
];

const PREV = 'M15 6l-6 6 6 6';
const NEXT = 'M9 6l6 6-6 6';
const AUTO_MS = 7000;

const fmtDate = (s: number) => new Date(s * 1000).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });

function releaseLine(it: StoreItem): string | null {
  if (it.comingSoon) return it.releaseText ?? (it.released ? fmtDate(it.released) : 'Próximamente');
  return it.released ? fmtDate(it.released) : null;
}

const tone = (pct: number) => (pct >= 70 ? 'pos' : pct >= 40 ? 'mix' : 'neg');

function Reviews({ it, long }: { it: StoreItem; long?: boolean }) {
  if (!it.reviews) return <span className="ss-rev none">{it.comingSoon ? 'Aún sin reseñas' : 'Sin reseñas suficientes'}</span>;
  return (
    <span className="ss-rev">
      <b className={tone(it.reviews.pct)}>{it.reviews.label}</b>{' '}
      <span>
        ({it.reviews.count.toLocaleString('es')} reseñas{long ? ` · ${it.reviews.pct} % positivas` : ''})
      </span>
    </span>
  );
}

function Price({ it }: { it: StoreItem }) {
  if (it.isFree) return <span className="ss-price"><span className="ss-final">Gratis</span></span>;
  if (!it.price) return it.comingSoon ? <span className="ss-price"><span className="ss-final soon">{releaseLine(it)}</span></span> : null;
  return (
    <span className="ss-price">
      {it.price.discount > 0 && <span className="ss-disc">-{it.price.discount}%</span>}
      {it.price.original && <s>{it.price.original}</s>}
      <span className="ss-final">{it.price.final}</span>
    </span>
  );
}

function Owned() {
  return (
    <span className="ss-owned">
      <Icon d={I.check} size={12} width={2.6} />
      En tu biblioteca
    </span>
  );
}

/**
 * Tienda de Steam: la portada pública de la tienda (destacados, ofertas y listas) con el estilo de
 * Playtrail. El orden es el de Steam; desde aquí se pueden ver tráileres y guardar en el Backlog.
 */
export function SteamStoreView({ entries, igdb, onAdd }: Props) {
  const [front, setFront] = useState<StoreFront | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [open, setOpen] = useState<StoreItem | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setError(null);
    loadStoreFront(reload > 0)
      .then((f) => alive && setFront(f))
      .catch((e: Error) => alive && setError(e.message || 'No se pudo contactar con Steam.'));
    return () => {
      alive = false;
    };
  }, [reload]);

  const owned = useMemo(() => new Set(entries.map((e) => e.game.externalIds.steamAppId).filter((x): x is string => !!x)), [entries]);

  const save = async (it: StoreItem) => {
    setSaving(it.appId);
    setSaveError(null);
    try {
      const g = await gameFromSteam(igdb, it);
      await onAdd({ gameId: g.id, status: 'backlog', rating: null, hoursPlayed: null, priority: null, game: g }, `${g.title} guardado en ${placeName('backlog', g)}`);
    } catch (e) {
      setSaveError(`No se pudo guardar ${it.name}: ${(e as Error).message || 'error desconocido'}`);
    } finally {
      setSaving(null);
    }
  };

  if (error && !front)
    return (
      <div className="dscroll">
        <div className="empty">
          <p className="t">No se pudo cargar la tienda de Steam</p>
          <p className="d">{error}</p>
          <div className="acts">
            <button type="button" className="primary" onClick={() => setReload((n) => n + 1)}>
              Reintentar
            </button>
          </div>
        </div>
      </div>
    );

  return (
    <div className="dscroll ss">
      {saveError && <p className="hint error">{saveError}</p>}
      {!front ? (
        <div className="ss-wait">
          <div className="skeleton ss-sk-hero" />
          <div className="ss-sk-row">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="skeleton" />
            ))}
          </div>
        </div>
      ) : (
        <>
          {front.featured.length > 0 && <Featured items={front.featured} owned={owned} onOpen={setOpen} />}
          {front.specials.length > 0 && <Specials items={front.specials} owned={owned} onOpen={setOpen} />}
          <Lists front={front} owned={owned} onOpen={setOpen} />
        </>
      )}
      {open && (
        <StoreItemModal
          it={open}
          owned={owned.has(open.appId)}
          saving={saving === open.appId}
          onSave={() => void save(open)}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

/* ---------- Destacados ---------- */

function Featured({ items, owned, onOpen }: { items: StoreItem[]; owned: Set<string>; onOpen: (it: StoreItem) => void }) {
  const [i, setI] = useState(0);
  const [peek, setPeek] = useState<string | null>(null);
  const [hover, setHover] = useState(false);
  const it = items[i % items.length];
  const go = (d: number) => {
    setPeek(null);
    setI((n) => (n + d + items.length) % items.length);
  };

  // Pasa solo, como en la tienda, salvo con el ratón encima.
  useEffect(() => {
    if (hover || items.length < 2) return;
    const t = window.setTimeout(() => go(1), AUTO_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, hover, items.length]);

  return (
    <section className="ss-sec" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <div className="ss-head">
        <h2>Destacados</h2>
      </div>
      <div className="ss-car">
        <button type="button" className="ss-arrow" aria-label="Anterior" onClick={() => go(-1)}>
          <Icon d={PREV} size={22} width={2.2} />
        </button>
        <div className="ss-hero" key={it.appId}>
          <button type="button" className="ss-hero-img" onClick={() => onOpen(it)} aria-label={`Ver ${it.name}`}>
            {(peek ?? it.capsule) && <img src={peek ?? it.capsule!} alt="" />}
          </button>
          <div className="ss-hero-side">
            <button type="button" className="ss-hero-title" onClick={() => onOpen(it)}>
              {it.name}
            </button>
            <Reviews it={it} />
            <div className="ss-shots" onMouseLeave={() => setPeek(null)}>
              {it.screenshots.slice(0, 4).map((s) => (
                <button type="button" key={s.thumb} onMouseEnter={() => setPeek(s.full)} onClick={() => onOpen(it)} aria-label="Ver capturas">
                  <img src={s.thumb} alt="" loading="lazy" />
                </button>
              ))}
            </div>
            <div className="ss-hero-foot">
              <span className="ss-hero-tags">
                {owned.has(it.appId) ? <Owned /> : it.earlyAccess ? 'Acceso anticipado' : it.tags.slice(0, 3).join(' · ')}
              </span>
              <Price it={it} />
            </div>
          </div>
        </div>
        <button type="button" className="ss-arrow" aria-label="Siguiente" onClick={() => go(1)}>
          <Icon d={NEXT} size={22} width={2.2} />
        </button>
      </div>
      <div className="ss-dots" role="tablist" aria-label="Destacados">
        {items.map((x, n) => (
          <button
            key={x.appId}
            type="button"
            role="tab"
            aria-selected={n === i}
            aria-label={x.name}
            className={n === i ? 'on' : ''}
            onClick={() => {
              setPeek(null);
              setI(n);
            }}
          />
        ))}
      </div>
    </section>
  );
}

/* ---------- Ofertas especiales ---------- */

function Specials({ items, owned, onOpen }: { items: StoreItem[]; owned: Set<string>; onOpen: (it: StoreItem) => void }) {
  const PER = 4;
  const pages = Math.ceil(items.length / PER);
  const [page, setPage] = useState(0);
  const shown = items.slice(page * PER, page * PER + PER);
  return (
    <section className="ss-sec">
      <div className="ss-head">
        <h2>Ofertas especiales</h2>
        {pages > 1 && (
          <span className="ss-pager">
            <button type="button" className="iconbtn" aria-label="Anteriores" onClick={() => setPage((p) => (p - 1 + pages) % pages)}>
              <Icon d={PREV} size={16} />
            </button>
            <span>
              {page + 1} / {pages}
            </span>
            <button type="button" className="iconbtn" aria-label="Siguientes" onClick={() => setPage((p) => (p + 1) % pages)}>
              <Icon d={NEXT} size={16} />
            </button>
          </span>
        )}
      </div>
      <div className="ss-deals">
        {shown.map((it) => (
          <button type="button" key={it.appId} className="ss-deal" onClick={() => onOpen(it)}>
            <span className="ss-deal-img">{it.header && <img src={it.header} alt="" loading="lazy" />}</span>
            <span className="ss-deal-body">
              <b>{it.name}</b>
              <span className="ss-deal-meta">{owned.has(it.appId) ? <Owned /> : it.reviews ? <Reviews it={it} /> : it.tags.slice(0, 2).join(' · ')}</span>
              <Price it={it} />
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

/* ---------- Listas con pestañas ---------- */

function Lists({ front, owned, onOpen }: { front: StoreFront; owned: Set<string>; onOpen: (it: StoreItem) => void }) {
  const [tab, setTab] = useState<ListTab>('popularNew');
  const list = front[tab];
  const [hot, setHot] = useState<string | null>(null);
  const preview = list.find((x) => x.appId === hot) ?? list[0];
  useEffect(() => setHot(null), [tab]);

  return (
    <section className="ss-sec">
      <div className="tabs ss-tabs" role="tablist">
        {LIST_TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={'tab' + (tab === t.key ? ' on' : '')} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </div>
      {list.length ? (
        <div className="ss-lists">
          <ol className="ss-rows">
            {list.map((it) => (
              <li key={it.appId}>
                <button
                  type="button"
                  className={'ss-row' + (preview?.appId === it.appId ? ' on' : '')}
                  onMouseEnter={() => setHot(it.appId)}
                  onFocus={() => setHot(it.appId)}
                  onClick={() => onOpen(it)}
                >
                  <span className="ss-row-img">{it.smallCapsule && <img src={it.smallCapsule} alt="" loading="lazy" />}</span>
                  <span className="ss-row-txt">
                    <b>{it.name}</b>
                    <span className="ss-row-tags">{it.tags.slice(0, 4).join(', ')}</span>
                    <span className="ss-row-date">
                      {owned.has(it.appId) ? <Owned /> : releaseLine(it) && `${it.comingSoon ? 'Previsto' : 'Lanzamiento'}: ${releaseLine(it)}`}
                    </span>
                  </span>
                  <Price it={it} />
                </button>
              </li>
            ))}
          </ol>
          {preview && <Preview it={preview} />}
        </div>
      ) : (
        <p className="prose ss-emptylist">Steam no ha devuelto nada en esta lista.</p>
      )}
    </section>
  );
}

function Preview({ it }: { it: StoreItem }) {
  return (
    <aside className="ss-prev" key={it.appId} aria-label={`Vista previa de ${it.name}`}>
      <b className="ss-prev-title">{it.name}</b>
      <Reviews it={it} />
      {it.tags.length > 0 && (
        <div className="tagrow">
          {it.tags.slice(0, 5).map((t) => (
            <span key={t} className="tagchip">
              {t}
            </span>
          ))}
        </div>
      )}
      <div className="ss-prev-shots">
        {it.screenshots.slice(0, 4).map((s) => (
          <img key={s.thumb} src={s.thumb} alt="" loading="lazy" />
        ))}
        {!it.screenshots.length && it.capsule && <img src={it.capsule} alt="" />}
      </div>
    </aside>
  );
}

/* ---------- Ficha ---------- */

function StoreItemModal({ it, owned, saving, onSave, onClose }: { it: StoreItem; owned: boolean; saving: boolean; onSave: () => void; onClose: () => void }) {
  const [media, setMedia] = useState<GameMedia | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let alive = true;
    loadSteamMedia(it.appId).then((m) => alive && setMedia(m));
    closeRef.current?.focus();
    return () => {
      alive = false;
    };
  }, [it.appId]);

  const when = releaseLine(it);
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal ss-modal" role="dialog" aria-modal="true" aria-labelledby="ss-title" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        <div className="modalhead">
          <h2 id="ss-title">{it.name}</h2>
          <button type="button" className="iconbtn" aria-label="Cerrar" onClick={onClose} ref={closeRef}>
            <Icon d={I.close} />
          </button>
        </div>
        <div className="ss-modal-body">
          <div className="ss-modal-media">
            <MediaGallery media={media} loading={!media} title={it.name} />
          </div>
          <div className="ss-modal-info">
            {it.earlyAccess && <span className="ea-tag">Acceso anticipado</span>}
            {it.description && <p className="ss-desc">{it.description}</p>}
            <dl className="ss-facts">
              <dt>Reseñas</dt>
              <dd>
                <Reviews it={it} long />
              </dd>
              {when && (
                <>
                  <dt>{it.comingSoon ? 'Previsto' : 'Lanzamiento'}</dt>
                  <dd>{when}</dd>
                </>
              )}
              {it.developers.length > 0 && (
                <>
                  <dt>Desarrollo</dt>
                  <dd>{it.developers.join(', ')}</dd>
                </>
              )}
            </dl>
            {it.tags.length > 0 && (
              <div className="tagrow">
                {it.tags.map((t) => (
                  <span key={t} className="tagchip">
                    {t}
                  </span>
                ))}
              </div>
            )}
            <div className="ss-modal-acts">
              <Price it={it} />
              <span className="spacer" />
              {owned ? (
                <Owned />
              ) : (
                <button type="button" className="primary" onClick={onSave} disabled={saving}>
                  <Icon d={I.plus} size={15} />
                  {saving ? 'Guardando…' : 'Guardar en Backlog'}
                </button>
              )}
            </div>
            <a className="dlink" href={steamStoreUrl(it.appId)} target="_blank" rel="noreferrer">
              Ver en la tienda de Steam ↗
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
