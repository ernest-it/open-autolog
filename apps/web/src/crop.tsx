import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { CARD_PHOTO_ASPECT, CropMath, cropOf, placePhoto, type Attachment, type Crop } from '@open-autolog/shared';
import { useFileUrl } from './files';

/** A vehicle's photo in a 16:9 box, showing the part chosen on the crop screen. */
export function CroppedPhoto({ photo, className }: { photo: Attachment; className?: string }) {
  const url = useFileUrl(photo.id);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const w = photo.width ?? natural?.w ?? 0;
  const h = photo.height ?? natural?.h ?? 0;
  // Worked out for a box 1000 wide, then written as percentages so it fits any width.
  const boxW = 1000;
  const boxH = boxW / CARD_PHOTO_ASPECT;
  const p = placePhoto(w, h, boxW, boxH, cropOf(photo));
  const pct = (n: number, of: number) => (n / of) * 100 + '%';
  const style: CSSProperties = w && h ? { width: pct(p.width, boxW), height: pct(p.height, boxH), left: pct(p.left, boxW), top: pct(p.top, boxH) } : { width: '100%', height: '100%', objectFit: 'cover' };
  return (
    <span className={'photo-box ' + (className ?? '')}>
      {url && <img src={url} alt="" style={style} draggable={false} onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />}
    </span>
  );
}

/**
 * Choose which part of a photo the card shows. A fixed frame in the card's shape stays put;
 * the photo is dragged and zoomed behind it. The photo file itself is never changed.
 */
export function CropScreen({
  photo,
  onCancel,
  onDone,
}: {
  photo: Attachment;
  onCancel: () => void;
  /** Called with the chosen area, or null for "Whole photo". */
  onDone: (crop: Crop | null) => void;
}) {
  const url = useFileUrl(photo.id);
  const area = useRef<HTMLDivElement>(null);
  const math = useRef<CropMath | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(photo.width && photo.height ? { w: photo.width, h: photo.height } : null);
  const [, redraw] = useState(0);
  const draw = () => redraw((n) => n + 1);
  const pointers = useRef(new Map<number, { x: number; y: number }>());

  // Lay the frame out when the photo's size is known, and again whenever the window changes.
  useLayoutEffect(() => {
    const el = area.current;
    if (!el || !size) return;
    const place = () => {
      const first = !math.current;
      const m = (math.current ??= new CropMath(size.w, size.h));
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      m.layout(r.width, r.height, 24, CARD_PHOTO_ASPECT, first ? cropOf(photo) : m.crop());
      draw();
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size?.w, size?.h]);

  // Scroll to zoom. Added by hand because React's wheel listener cannot stop the page scrolling.
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      math.current?.zoom(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
      draw();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [onCancel]);

  const point = (e: ReactPointerEvent) => {
    const r = area.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const spread = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null;
  };
  const onDown = (e: ReactPointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, point(e));
  };
  const onMove = (e: ReactPointerEvent) => {
    const m = math.current;
    const last = pointers.current.get(e.pointerId);
    if (!m || !last) return;
    const now = point(e);
    if (pointers.current.size === 1) {
      m.pan(now.x - last.x, now.y - last.y);
      pointers.current.set(e.pointerId, now);
    } else {
      // Two fingers: zoom around the point between them, and follow it as it moves.
      const before = spread();
      pointers.current.set(e.pointerId, now);
      const after = spread();
      if (before && after && before.d > 0) {
        m.zoom(after.d / before.d, after.x, after.y);
        m.pan(after.x - before.x, after.y - before.y);
      }
    }
    draw();
  };
  const onUp = (e: ReactPointerEvent) => {
    pointers.current.delete(e.pointerId);
  };
  const onKey = (e: React.KeyboardEvent) => {
    const m = math.current;
    if (!m) return;
    const step = e.shiftKey ? 60 : 20;
    const cx = (m.left + m.right) / 2;
    const cy = (m.top + m.bottom) / 2;
    if (e.key === 'ArrowLeft') m.pan(step, 0);
    else if (e.key === 'ArrowRight') m.pan(-step, 0);
    else if (e.key === 'ArrowUp') m.pan(0, step);
    else if (e.key === 'ArrowDown') m.pan(0, -step);
    else if (e.key === '+' || e.key === '=') m.zoom(1.15, cx, cy);
    else if (e.key === '-' || e.key === '_') m.zoom(1 / 1.15, cx, cy);
    else return;
    e.preventDefault();
    draw();
  };

  const m = math.current;
  return (
    <div className="crop-screen" role="dialog" aria-modal="true" aria-label="Crop photo">
      <p className="crop-hint">
        Drag to move, pinch or scroll to zoom, to choose what the card shows.
        <br />
        The photo itself isn't changed.
      </p>
      <div
        ref={area}
        className="crop-area"
        tabIndex={0}
        aria-label="Photo. Arrow keys move it, plus and minus zoom."
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={onKey}
      >
        {url && (
          <img
            src={url}
            alt=""
            draggable={false}
            onLoad={(e) => !size && setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            style={m && size ? { width: size.w * m.scale, height: size.h * m.scale, transform: 'translate(' + m.tx + 'px,' + m.ty + 'px)' } : { visibility: 'hidden' }}
          />
        )}
        {m && (
          <>
            <div className="crop-dim" style={{ left: 0, right: 0, top: 0, height: m.top }} />
            <div className="crop-dim" style={{ left: 0, right: 0, top: m.bottom, bottom: 0 }} />
            <div className="crop-dim" style={{ left: 0, width: m.left, top: m.top, height: m.bottom - m.top }} />
            <div className="crop-dim" style={{ left: m.right, right: 0, top: m.top, height: m.bottom - m.top }} />
            <div className="crop-frame" style={{ left: m.left, top: m.top, width: m.right - m.left, height: m.bottom - m.top }} />
          </>
        )}
        {!url && <p className="crop-loading">Loading the photo…</p>}
      </div>
      <div className="crop-bar">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" onClick={() => onDone(null)}>
          Whole photo
        </button>
        <button type="button" className="primary" disabled={!m} onClick={() => m && onDone(m.crop())}>
          Done
        </button>
      </div>
    </div>
  );
}
