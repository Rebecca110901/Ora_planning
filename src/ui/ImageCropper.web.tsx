/**
 * Decupare simplă pentru iPhone: tragi de colțuri sau muți chenarul ca să păstrezi doar pasajul.
 * Coordonatele sunt relative (0–1) față de imagine.
 */
import { useRef } from 'react';
import { colors } from './theme';

export type CropBox = { x: number; y: number; w: number; h: number };
type Mode = 'move' | 'tl' | 'tr' | 'bl' | 'br';
const MIN = 0.08;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function ImageCropper({ src, box, onChange }: { src: string; box: CropBox; onChange: (b: CropBox) => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const drag = useRef<{ mode: Mode; x0: number; y0: number; b0: CropBox } | null>(null);

  const start = (mode: Mode) => (e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    drag.current = { mode, x0: e.clientX, y0: e.clientY, b0: box };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current, r = wrap.current?.getBoundingClientRect();
    if (!d || !r) return;
    const dx = (e.clientX - d.x0) / r.width, dy = (e.clientY - d.y0) / r.height;
    const b = d.b0;
    let { x, y, w, h } = b;
    if (d.mode === 'move') { x = clamp(b.x + dx, 0, 1 - b.w); y = clamp(b.y + dy, 0, 1 - b.h); }
    if (d.mode === 'tl' || d.mode === 'bl') { x = clamp(b.x + dx, 0, b.x + b.w - MIN); w = b.x + b.w - x; }
    if (d.mode === 'tr' || d.mode === 'br') { w = clamp(b.w + dx, MIN, 1 - b.x); }
    if (d.mode === 'tl' || d.mode === 'tr') { y = clamp(b.y + dy, 0, b.y + b.h - MIN); h = b.y + b.h - y; }
    if (d.mode === 'bl' || d.mode === 'br') { h = clamp(b.h + dy, MIN, 1 - b.y); }
    onChange({ x, y, w, h });
  };
  const end = () => { drag.current = null; };
  const pct = (v: number) => `${v * 100}%`;
  const handle = (mode: Mode, left: number, top: number) => (
    <div key={mode} onPointerDown={start(mode)} aria-label="Ajustează decuparea"
      style={{ position: 'absolute', left: pct(left), top: pct(top), width: 44, height: 44, marginLeft: -22, marginTop: -22, touchAction: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2 }}>
      <div style={{ width: 16, height: 16, borderRadius: 8, background: colors.surfaceRaised, border: `1.5px solid ${colors.ink}` }} />
    </div>
  );

  return (
    <div ref={wrap} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
      style={{ position: 'relative', width: '100%', userSelect: 'none', touchAction: 'none', borderRadius: 10, overflow: 'hidden', background: colors.surfaceRaised }}>
      <img src={src} alt="Pagina fotografiată" draggable={false} style={{ display: 'block', width: '100%', height: 'auto' }} />
      {/* zonele din afara chenarului, estompate */}
      <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
        <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: pct(box.y), background: 'rgba(30,28,24,0.45)' }} />
        <div style={{ position: 'absolute', left: 0, right: 0, top: pct(box.y + box.h), bottom: 0, background: 'rgba(30,28,24,0.45)' }} />
        <div style={{ position: 'absolute', left: 0, width: pct(box.x), top: pct(box.y), height: pct(box.h), background: 'rgba(30,28,24,0.45)' }} />
        <div style={{ position: 'absolute', left: pct(box.x + box.w), right: 0, top: pct(box.y), height: pct(box.h), background: 'rgba(30,28,24,0.45)' }} />
      </div>
      <div onPointerDown={start('move')} aria-label="Mută decuparea"
        style={{ position: 'absolute', left: pct(box.x), top: pct(box.y), width: pct(box.w), height: pct(box.h), border: `1.5px solid ${colors.surfaceRaised}`, boxShadow: '0 0 0 1px rgba(0,0,0,0.25)', touchAction: 'none', cursor: 'move' }} />
      {handle('tl', box.x, box.y)}
      {handle('tr', box.x + box.w, box.y)}
      {handle('bl', box.x, box.y + box.h)}
      {handle('br', box.x + box.w, box.y + box.h)}
    </div>
  );
}
