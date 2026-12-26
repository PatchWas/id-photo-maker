// The app's own illustrations and icons (plain SVG), plus the realistic example photos.
// The photos are AI-generated pictures of a fictional person (not a real individual).
import { t } from '../i18n';
import { useId, useState, type CSSProperties, type ReactNode } from 'react';
import heroAfter from '../assets/examples/hero-after.webp';
import heroBefore from '../assets/examples/hero-before.webp';
import tile1inch from '../assets/examples/tile-1inch.webp';
import exGood from '../assets/examples/example-good.webp';
import exCovered from '../assets/examples/example-covered.webp';
import exShadow from '../assets/examples/example-shadow.webp';
import exCropped from '../assets/examples/example-cropped.webp';
import exTurned from '../assets/examples/example-turned.webp';

export type PersonVariant = 'good' | 'covered' | 'shadow' | 'cropped' | 'turned';

/** A simple portrait illustration used on tiles, the hero and the do/don't examples. */
export function Person({ variant = 'good', bg = '#E8EEF7', shirt = 'suit', className }: { variant?: PersonVariant; bg?: string; shirt?: 'suit' | 'tee'; className?: string }) {
  const id = `p-${variant}-${shirt}`;
  const turned = variant === 'turned';
  const dy = variant === 'cropped' ? -22 : 0;
  return (
    <svg viewBox="0 0 100 120" className={className} aria-hidden="true" preserveAspectRatio="xMidYMid slice">
      <defs>
        <clipPath id={`${id}-head`}>
          <ellipse cx="50" cy="50" rx="19" ry="23" />
        </clipPath>
      </defs>
      <rect width="100" height="120" fill={bg} />
      <g transform={`translate(0 ${dy})`}>
        {/* shoulders */}
        {shirt === 'suit' ? (
          <>
            <path d="M8 124c2-22 16-32 42-34 26 2 40 12 42 34z" fill="#2B3447" />
            <path d="M40 90l10 18 10-18z" fill="#fff" />
            <path d="M48 93h4l2 22-4 5-4-5z" fill="#3E4C6E" />
          </>
        ) : (
          <path d="M8 124c2-22 16-32 42-34 26 2 40 12 42 34z" fill="#F7F8FA" stroke="#DCE2EC" />
        )}
        {/* neck */}
        <path d="M43 70h14v18c-4 4-10 4-14 0z" fill="#E6B795" />
        {/* head */}
        <g transform={turned ? 'translate(4 0) rotate(-10 50 50)' : undefined}>
          <ellipse cx="50" cy="50" rx="19" ry="23" fill="#F1C9A8" />
          <ellipse cx={turned ? 29.5 : 31} cy="52" rx="3" ry="5" fill="#E8B996" />
          {!turned && <ellipse cx="69" cy="52" rx="3" ry="5" fill="#E8B996" />}
          {/* eyes, brows, nose, mouth */}
          <g transform={turned ? 'translate(-6 0)' : undefined}>
            <ellipse cx="43" cy="50" rx="2" ry="2.2" fill="#2A2A33" />
            <ellipse cx="57" cy="50" rx="2" ry="2.2" fill="#2A2A33" />
            <path d="M39 44.5q4-2 8 0M53 44.5q4-2 8 0" stroke="#4A3528" strokeWidth="1.4" fill="none" strokeLinecap="round" />
            <path d="M50 52v6l-2 1.5" stroke="#D69E7D" strokeWidth="1.2" fill="none" strokeLinecap="round" />
            <path d="M45 64q5 2.5 10 0" stroke="#B5675A" strokeWidth="1.5" fill="none" strokeLinecap="round" />
          </g>
          {/* hair */}
          <path d="M30 48c-2-18 8-28 21-28 13 0 22 9 20 27-3-9-9-14-16-15-7 4-16 6-25 16z" fill="#3A2A22" />
          {variant === 'shadow' && <rect x="50" y="20" width="30" height="60" fill="#1B1B2A" opacity="0.38" clipPath={`url(#${id}-head)`} />}
          {variant === 'covered' && <path d="M33 55c6-2 28-2 34 0 0 9-6 17-17 17s-17-8-17-17z" fill="#FAFBFD" stroke="#D5DBE6" />}
        </g>
      </g>
    </svg>
  );
}

/** Example photo for each spot in the app. */
export const PHOTOS = {
  heroAfter,
  heroBefore,
  tile1inch,
  good: exGood,
  covered: exCovered,
  shadow: exShadow,
  cropped: exCropped,
  turned: exTurned,
} as const;

/**
 * A decorative example photo that fills its frame (cropped to fit).
 * If the image can't load, the drawn `fallback` shows instead.
 */
export function Photo({ src, className, position = 'center top', fallback }: { src: string; className?: string; position?: string; fallback: ReactNode }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <>{fallback}</>;
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      decoding="async"
      draggable={false}
      className={`${className ?? ''} object-cover`}
      style={{ objectPosition: position }}
      onError={() => setFailed(true)}
    />
  );
}

/** Green tick or red cross badge for the photo examples. */
export function Verdict({ ok }: { ok: boolean }) {
  return (
    <span className={`absolute -bottom-1.5 -right-1.5 inline-flex size-7 items-center justify-center rounded-full text-on-fill shadow ring-2 ring-bg ${ok ? 'bg-ok' : 'bg-accent'}`} aria-hidden="true">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        {ok ? <path d="M3 7.5l2.6 2.6L11 4.5" /> : <path d="M4 4l6 6M10 4l-6 6" />}
      </svg>
    </span>
  );
}

/** Small printer with a photo sliding out, for the popup after an upload. */
export function Printer() {
  return (
    <svg width="112" height="96" viewBox="0 0 112 96" aria-hidden="true" className="overflow-visible">
      <rect x="22" y="22" width="68" height="18" rx="3" fill="#C9D4E5" />
      <g className="animate-print">
        <rect x="32" y="4" width="48" height="52" rx="2" fill="#fff" stroke="#D5DCE8" />
        <rect x="36" y="8" width="40" height="44" fill="#BFD6F6" />
        <circle cx="56" cy="24" r="8" fill="#F1C9A8" />
        <path d="M54 14c-6 0-9 5-8 10 3-4 8-6 15-5 1-3-2-5-7-5z" fill="#3A2A22" />
        <path d="M40 52c1-10 7-14 16-14s15 4 16 14z" fill="#2B3447" />
      </g>
      <rect x="10" y="36" width="92" height="38" rx="9" fill="#8C9BB8" />
      <rect x="10" y="36" width="92" height="12" rx="6" fill="#A3B0C8" />
      <rect x="22" y="56" width="50" height="7" rx="3.5" fill="#E9EEF6" />
      <circle cx="82" cy="59.5" r="3" fill="#9FB0CC" />
      <circle cx="92" cy="59.5" r="3" fill="#3FBF86" />
      <rect x="24" y="74" width="64" height="10" rx="2" fill="#6F7E9C" />
    </svg>
  );
}

/** Sparkles thrown by the wand, all landing clear of the face: where each lands (px from the tip), size, colour, delay (s). */
const SPARKS: [number, number, number, string, number][] = [
  [-78, -92, 1.1, '#FFC94D', 0.08],
  [-34, -112, 0.75, '#FF9EC4', 0.02],
  [26, -104, 1.25, '#FFC94D', 0.1],
  [48, -58, 0.8, '#8FC1FF', 0],
  [-98, -34, 0.8, '#8FC1FF', 0.05],
  [-90, 26, 1.05, '#FFC94D', 0.12],
  [-40, 46, 0.7, '#FF9EC4', 0.03],
  [22, -74, 0.6, '#FFFFFF', 0],
  [-82, -58, 0.55, '#FFFFFF', 0.06],
];

/** A magic wand for the popup during an edit: it flicks, and the "before" example photo turns into the "after" one. */
export function MagicPhoto() {
  return (
    <div className="relative mb-2 mr-2 h-[156px] w-[130px]" aria-hidden="true">
      <div className="absolute inset-0 overflow-hidden rounded-xl shadow-[0_6px_18px_var(--color-shadow-strong)] ring-1 ring-line">
        {/* turned and moved so the eyes sit where they are in the "after" photo */}
        <div className="absolute inset-0 origin-[52%_35.4%] -translate-x-[1.7%] translate-y-[3.2%] rotate-[5.4deg] scale-[1.2]">
          <Photo src={PHOTOS.heroBefore} className="block size-full" fallback={<div className="size-full bg-track" />} />
        </div>
        {/* spreads out from the tip of the wand */}
        <div className="magic-reveal absolute inset-0">
          <div className="absolute inset-0 origin-[50.3%_38.6%] scale-[1.2]">
            <Photo src={PHOTOS.heroAfter} className="block size-full" fallback={<div className="size-full bg-tint" />} />
          </div>
        </div>
        <span className="magic-ring absolute left-[72%] top-[66%] -ml-[140px] -mt-[140px] size-[280px] rounded-full border-[10px] border-white/80 shadow-[0_0_22px_8px_rgb(255_214_110/0.75),inset_0_0_18px_6px_rgb(255_214_110/0.6)]" />
      </div>
      {/* everything here is placed from the tip of the wand */}
      <div className="absolute left-[72%] top-[66%]">
        <svg viewBox="0 0 80 80" className="magic-wand absolute -left-[10px] -top-[10px] size-[80px] overflow-visible drop-shadow-[0_3px_4px_rgb(0_0_0/0.35)]">
          <defs>
            <linearGradient id="wand-stick" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0" stopColor="#151B33" />
              <stop offset="0.55" stopColor="#4A5688" />
              <stop offset="1" stopColor="#1D2545" />
            </linearGradient>
            <linearGradient id="wand-tip" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0" stopColor="#C9D2E6" />
              <stop offset="0.5" stopColor="#FFFFFF" />
              <stop offset="1" stopColor="#D5DCEC" />
            </linearGradient>
          </defs>
          <g transform="translate(10 10) rotate(45)">
            <rect x="0" y="-4" width="80" height="8" rx="3" fill="url(#wand-stick)" stroke="#8894BD" strokeWidth="0.8" />
            <rect x="0" y="-4" width="17" height="8" rx="3" fill="url(#wand-tip)" />
            <rect x="66" y="-4" width="14" height="8" rx="3" fill="url(#wand-tip)" />
          </g>
        </svg>
        <span className="magic-glow absolute -left-5 -top-5 size-10 rounded-full bg-[radial-gradient(circle,#fff_0%,rgb(255_221_130/0.9)_30%,transparent_70%)]" />
        {SPARKS.map(([x, y, k, color, delay]) => (
          <svg
            key={`${x} ${y}`}
            viewBox="-8 -8 16 16"
            className="magic-spark absolute -left-2.5 -top-2.5 size-5"
            style={{ '--x': `${x}px`, '--y': `${y}px`, '--k': k, animationDelay: `${delay}s` } as CSSProperties}
          >
            <path d="M0-7C.8-2 2-.8 7 0 2 .8.8 2 0 7-.8 2-2 .8-7 0-2-.8-.8-2 0-7z" fill={color} />
          </svg>
        ))}
      </div>
    </div>
  );
}

/** Hero art: an edited ID photo next to the original snapshot. */
export function HeroArt() {
  return (
    <div className="relative h-full w-full" aria-hidden="true">
      <div className="absolute right-[30%] top-[6%] w-[46%] rotate-[-5deg] rounded-md bg-paper p-1.5 pb-4 shadow-xl">
        <Photo src={PHOTOS.heroAfter} className="block aspect-[5/6] w-full rounded-sm" fallback={<Person bg="#BFD6F6" className="block aspect-[5/6] w-full rounded-sm" />} />
        <span className="absolute -left-2 -top-3 rotate-[-8deg] rounded bg-amber-200 px-1.5 text-[10px] font-semibold text-amber-950">{t.after}</span>
      </div>
      <div className="absolute bottom-[4%] right-[4%] w-[34%] rotate-[6deg] rounded-md bg-paper p-1 pb-3 shadow-lg">
        <Photo src={PHOTOS.heroBefore} className="block aspect-[5/6] w-full rounded-sm" fallback={<Person bg="#D9CBB8" shirt="tee" className="block aspect-[5/6] w-full rounded-sm" />} />
        <span className="absolute -right-1 -top-3 rotate-[6deg] rounded bg-paper px-1.5 text-[10px] font-semibold text-slate-800 shadow">{t.before}</span>
      </div>
    </div>
  );
}

export function ShieldIcon({ className = 'size-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M12 2.5l8 3v6c0 5-3.4 9-8 10.5C7.4 20.5 4 16.5 4 11.5v-6z" fill="currentColor" opacity="0.9" />
      <path d="M8.5 12l2.5 2.5 4.5-5" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export const Icon = {
  back: (p: { className?: string }) => (
    <svg viewBox="0 0 24 24" className={p.className ?? 'size-6'} aria-hidden="true" {...stroke}>
      <path d="M15 5l-7 7 7 7" />
    </svg>
  ),
  undo: (p: { className?: string }) => (
    <svg viewBox="0 0 24 24" className={p.className ?? 'size-5'} aria-hidden="true" {...stroke}>
      <path d="M9 14L4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </svg>
  ),
  redo: (p: { className?: string }) => (
    <svg viewBox="0 0 24 24" className={p.className ?? 'size-5'} aria-hidden="true" {...stroke}>
      <path d="M15 14l5-5-5-5" />
      <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
    </svg>
  ),
  rotatePage: (p: { className?: string }) => (
    <svg viewBox="0 0 24 24" className={p.className ?? 'size-5'} aria-hidden="true" {...stroke}>
      <path d="M20 12a8 8 0 1 1-2.5-5.8L20 8.5" />
      <path d="M20 3.5v5h-5" />
    </svg>
  ),
  chevron: (p: { className?: string }) => (
    <svg viewBox="0 0 24 24" className={p.className ?? 'size-5'} aria-hidden="true" {...stroke}>
      <path d="M9 5l7 7-7 7" />
    </svg>
  ),
  search: (p: { className?: string }) => (
    <svg viewBox="0 0 24 24" className={p.className ?? 'size-5'} aria-hidden="true" {...stroke}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4 4" />
    </svg>
  ),
  globe: (p: { className?: string }) => (
    <svg viewBox="0 0 24 24" className={p.className ?? 'size-5'} aria-hidden="true" {...stroke}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
    </svg>
  ),
  folder: (p: { className?: string }) => (
    <svg viewBox="0 0 24 24" className={p.className ?? 'size-5'} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </svg>
  ),
  camera: (p: { className?: string }) => (
    <svg viewBox="0 0 24 24" className={p.className ?? 'size-5'} aria-hidden="true" {...stroke}>
      <path d="M4 8h3l1.7-2.5h6.6L17 8h3a1 1 0 0 1 1 1v9.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
      <circle cx="12" cy="13.5" r="3.6" />
    </svg>
  ),
  image: (p: { className?: string }) => (
    <svg viewBox="0 0 24 24" className={p.className ?? 'size-5'} aria-hidden="true" {...stroke}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="M4 17l4.5-4 3 2.5L16 11l4.5 4.5" />
    </svg>
  ),
  lock: (p: { className?: string }) => (
    <svg viewBox="0 0 24 24" className={p.className ?? 'size-4'} aria-hidden="true" {...stroke}>
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3" />
    </svg>
  ),
  custom: (p: { className?: string }) => (
    <svg viewBox="0 0 24 24" className={p.className ?? 'size-7'} aria-hidden="true" {...stroke}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
      <path d="M8 16l2-5 2 3 1.5-2L16 16M8 8h.01" />
      <path d="M17 3.5v3M20.5 7h-3" />
    </svg>
  ),
  grid: (p: { className?: string }) => (
    <svg viewBox="0 0 24 24" className={p.className ?? 'size-7'} aria-hidden="true" {...stroke}>
      <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
    </svg>
  ),
  plane: (p: { className?: string }) => (
    <svg viewBox="0 0 24 24" className={p.className ?? 'size-7'} aria-hidden="true" {...stroke}>
      <path d="M3 13.5l18-8-5.5 15-3.5-6.5z" />
      <path d="M12 14l3.5-4" />
    </svg>
  ),
  bulb: (p: { className?: string }) => (
    <svg viewBox="0 0 24 24" className={p.className ?? 'size-7'} aria-hidden="true" {...stroke}>
      <path d="M9 17h6M10 20.5h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V17h5v-1.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z" />
    </svg>
  ),
  hand: (p: { className?: string }) => (
    <svg viewBox="0 0 24 24" className={p.className ?? 'size-4'} aria-hidden="true" {...stroke}>
      <path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V11m0-1.5a1.5 1.5 0 0 1 3 0V12m0-1a1.5 1.5 0 0 1 3 0v4a6 6 0 0 1-6 6h-.5a6 6 0 0 1-4.8-2.4L4.5 15.5a1.6 1.6 0 0 1 2.4-2.1L9 15" />
    </svg>
  ),
  eye: (p: { className?: string }) => (
    <svg viewBox="0 0 24 24" className={p.className ?? 'size-4'} aria-hidden="true" {...stroke}>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  ),
  printer: (p: { className?: string }) => (
    <svg viewBox="0 0 24 24" className={p.className ?? 'size-5'} aria-hidden="true" {...stroke}>
      <path d="M7 8.5V3.5h10v5" />
      <rect x="3.5" y="8.5" width="17" height="8.5" rx="2" />
      <rect x="7" y="13.5" width="10" height="7" rx="1" />
      <path d="M17 11.5h.01" />
    </svg>
  ),
  guides: (p: { className?: string }) => (
    <svg viewBox="0 0 24 24" className={p.className ?? 'size-4'} aria-hidden="true" {...stroke}>
      <path d="M3 7h18M3 12h18M3 17h18" strokeDasharray="2.5 2.5" />
    </svg>
  ),
};

/** App mark in the header: a face framed by camera corners on a glassy blue tile. Same colours in light and dark mode. */
export function AppMark() {
  const id = useId();
  const tile = `${id}-tile`;
  const rim = `${id}-rim`;
  const face = `${id}-face`;
  return (
    <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id={tile} x1="5" y1="0" x2="27" y2="32" gradientUnits="userSpaceOnUse">
          <stop stopColor="#5AB0FF" />
          <stop offset="0.5" stopColor="#2F6BF0" />
          <stop offset="1" stopColor="#5A3FE0" />
        </linearGradient>
        <linearGradient id={rim} x1="16" y1="0" x2="16" y2="32" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFF" stopOpacity="0.7" />
          <stop offset="0.4" stopColor="#FFF" stopOpacity="0.06" />
          <stop offset="1" stopColor="#FFF" stopOpacity="0.25" />
        </linearGradient>
        <linearGradient id={face} x1="16" y1="8" x2="16" y2="24" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFF" />
          <stop offset="1" stopColor="#D6E4FF" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9.5" fill={`url(#${tile})`} />
      <rect x="0.4" y="0.4" width="31.2" height="31.2" rx="9.1" fill="none" stroke={`url(#${rim})`} strokeWidth="0.8" />
      <path
        d="M6 11V9.5a3.5 3.5 0 0 1 3.5-3.5H11M21 6h1.5a3.5 3.5 0 0 1 3.5 3.5V11M26 21v1.5a3.5 3.5 0 0 1-3.5 3.5H21M11 26H9.5a3.5 3.5 0 0 1-3.5-3.5V21"
        fill="none"
        stroke="#FFF"
        strokeOpacity="0.85"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="16" cy="12.8" r="3.9" fill={`url(#${face})`} />
      <path d="M9.4 22.3c.5-3.2 3.2-4.5 6.6-4.5s6.1 1.3 6.6 4.5c.1.6-.3 1-.9 1H10.3c-.6 0-1-.4-.9-1Z" fill={`url(#${face})`} />
    </svg>
  );
}
