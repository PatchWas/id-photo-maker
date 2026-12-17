import { useEffect, useRef } from 'react';
import { t } from '../i18n';
import type { Markers } from '../lib/geometry';

interface Props {
  src: HTMLCanvasElement;
  markers: Markers;
  onChange: (m: Markers) => void;
}

type Key = 'crown' | 'eyes' | 'chin' | 'center';

/** Drag horizontal lines onto crown, eyes and chin, and a dot onto the face centre, on the original photo. */
export default function MarkerEditor({ src, markers, onChange }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Key | null>(null);
  const mRef = useRef(markers);
  mRef.current = markers;
  const W = src.width,
    H = src.height;

  useEffect(() => {
    const c = canvas.current!;
    const k = Math.min(1, 900 / Math.max(W, H));
    c.width = Math.round(W * k);
    c.height = Math.round(H * k);
    c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
  }, [src, W, H]);

  const toSrc = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };

  const move = (key: Key, p: { x?: number; y?: number }) => {
    const m = mRef.current;
    const clampY = (y: number) => Math.max(0, Math.min(H, y));
    if (key === 'center' && p.x !== undefined) {
      const dx = p.x - m.eyes.x;
      onChange({ ...m, crown: { ...m.crown, x: m.crown.x + dx }, eyes: { ...m.eyes, x: p.x }, chin: { ...m.chin, x: m.chin.x + dx } });
      return;
    }
    if (key !== 'center' && p.y !== undefined) {
      let y = clampY(p.y);
      // keep order crown < eyes < chin
      const gap = H * 0.01;
      if (key === 'crown') y = Math.min(y, m.eyes.y - gap);
      if (key === 'eyes') y = Math.max(m.crown.y + gap, Math.min(y, m.chin.y - gap));
      if (key === 'chin') y = Math.max(y, m.eyes.y + gap);
      onChange({ ...m, [key]: { ...m[key], y } });
    }
  };

  const sw = Math.max(W, H) / 400;
  const lines: { key: Exclude<Key, 'center'>; label: string; color: string }[] = [
    { key: 'crown', label: t.crown, color: '#ff5a4e' },
    { key: 'eyes', label: t.eyeLine, color: '#2f7bf0' },
    { key: 'chin', label: t.chin, color: '#ff5a4e' },
  ];
  const fs = Math.max(W, H) / 32;

  return (
    <div className="relative mx-auto w-full" style={{ maxWidth: `min(100%, calc(62dvh * ${W / H}))` }}>
      <canvas ref={canvas} className="block w-full rounded-lg" />
      <svg
        ref={svg}
        className="absolute inset-0 h-full w-full touch-none"
        viewBox={`0 0 ${W} ${H}`}
        onPointerMove={(e) => drag.current && move(drag.current, toSrc(e))}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        {lines.map((l) => {
          const y = markers[l.key].y;
          return (
            <g
              key={l.key}
              role="slider"
              tabIndex={0}
              aria-label={l.label}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round((y / H) * 100)}
              aria-orientation="vertical"
              className="cursor-ns-resize focus:outline-none [&:focus>line]:stroke-[6]"
              onPointerDown={(e) => {
                (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId);
                drag.current = l.key;
              }}
              onKeyDown={(e) => {
                const d = (e.shiftKey ? 10 : 2) * (H / 400);
                if (e.key === 'ArrowUp') move(l.key, { y: y - d });
                else if (e.key === 'ArrowDown') move(l.key, { y: y + d });
                else return;
                e.preventDefault();
              }}
            >
              <line x1="0" x2={W} y1={y} y2={y} stroke="transparent" strokeWidth={fs * 1.6} />
              <line x1="0" x2={W} y1={y} y2={y} stroke={l.color} strokeWidth={sw * 2} />
              <rect x={fs * 0.4} y={y - fs * 0.7} width={fs * 3.6} height={fs * 1.4} rx={fs * 0.35} fill={l.color} />
              <text x={fs * 2.2} y={y + fs * 0.32} fontSize={fs * 0.85} textAnchor="middle" fill="#fff" fontFamily="Inter, system-ui" fontWeight="600">
                {l.label}
              </text>
            </g>
          );
        })}
        <circle
          role="slider"
          tabIndex={0}
          aria-label={t.faceCentre}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round((markers.eyes.x / W) * 100)}
          cx={markers.eyes.x}
          cy={markers.eyes.y}
          r={fs * 0.55}
          fill="#2f7bf0"
          stroke="#fff"
          strokeWidth={sw * 1.5}
          className="cursor-ew-resize"
          onPointerDown={(e) => {
            (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId);
            drag.current = 'center';
          }}
          onKeyDown={(e) => {
            const d = (e.shiftKey ? 10 : 2) * (W / 400);
            if (e.key === 'ArrowLeft') move('center', { x: markers.eyes.x - d });
            else if (e.key === 'ArrowRight') move('center', { x: markers.eyes.x + d });
            else return;
            e.preventDefault();
          }}
        />
      </svg>
    </div>
  );
}
