import { useLayoutEffect, useRef, useState } from 'react';

/**
 * The glass pill that slides to the chosen option of a segmented control.
 * Put it first inside a `.seg` (or any positioned row), before the option buttons.
 */
export default function GlassThumb({ index }: { index: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const option = ref.current?.parentElement?.children[index + 1] as HTMLElement | undefined;
    if (!option) return;
    const measure = () => setAt((o) => (o && o.x === option.offsetLeft && o.w === option.offsetWidth ? o : { x: option.offsetLeft, w: option.offsetWidth }));
    measure();
    // Another language, a loaded font or a resized panel moves the options
    const ro = new ResizeObserver(measure);
    ro.observe(option);
    ro.observe(option.parentElement!);
    return () => ro.disconnect();
  }, [index]);
  return <span ref={ref} aria-hidden="true" className="seg-thumb" style={at ? { width: at.w, transform: `translateX(${at.x}px)` } : { visibility: 'hidden' }} />;
}
