import { useEffect, useRef } from 'react';

/** Small square of the user's photo, taken from the top so the face shows. Drawn on this device; decoration only. */
export default function PhotoThumb({ src, className = '', whole }: { src: HTMLCanvasElement; className?: string; whole?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const k = Math.min(1, 240 / Math.min(src.width, src.height));
    c.width = Math.round(src.width * k);
    c.height = Math.round(src.height * k);
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, c.width, c.height);
  }, [src]);
  return <canvas ref={ref} aria-hidden="true" className={`block shrink-0 ${whole ? 'object-contain' : 'object-cover object-top'} ${className}`} />;
}
