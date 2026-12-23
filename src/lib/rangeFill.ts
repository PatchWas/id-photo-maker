import type { CSSProperties } from 'react';

/** Style for a slider: colours its track up to the current value (see `--fill` in index.css). */
export const rangeFill = (value: number, min: number, max: number) => ({ '--fill': `${((value - min) / (max - min)) * 100}%` }) as CSSProperties;
