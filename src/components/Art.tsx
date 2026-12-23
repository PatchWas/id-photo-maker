// The app's own illustrations and icons (plain SVG), plus the realistic example photos.
// The photos are AI-generated pictures of a fictional person (not a real individual).
import { useState, type ReactNode } from 'react';
import heroAfter from '../assets/examples/hero-after.webp';
import heroBefore from '../assets/examples/hero-before.webp';
import tile1inch from '../assets/examples/tile-1inch.webp';
import exGood from '../assets/examples/example-good.webp';
import exCovered from '../assets/examples/example-covered.webp';
import exShadow from '../assets/examples/example-shadow.webp';
import exCropped from '../assets/examples/example-cropped.webp';
import exTurned from '../assets/examples/example-turned.webp';
import outfitNavy from '../assets/examples/outfit-navy.webp';
import outfitBlack from '../assets/examples/outfit-black.webp';
import outfitWhite from '../assets/examples/outfit-white.webp';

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
  outfitNavy,
  outfitBlack,
  outfitWhite,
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

/** The "before" example photo being edited into the "after" one, for the processing popup: a wand sweeps across it and leaves a new background and outfit. */
export function EditingPhoto() {
  const sparkle = 'M0-7C.8-2 2-.8 7 0 2 .8.8 2 0 7-.8 2-2 .8-7 0-2-.8-.8-2 0-7z';
  return (
    <div className="relative h-[164px] w-[139px]" aria-hidden="true">
      <div className="absolute inset-1.5 overflow-hidden rounded-md">
        {/* turned and moved so the eyes sit where they are in the "after" photo */}
        <div className="absolute inset-0 origin-[52%_35.4%] -translate-x-[1.7%] translate-y-[3.2%] rotate-[5.4deg] scale-[1.2]">
          <Photo src={PHOTOS.heroBefore} className="block size-full" fallback={<div className="size-full bg-track" />} />
        </div>
        <div className="edit-reveal absolute inset-0">
          <div className="absolute inset-0 origin-[50.3%_38.6%] scale-[1.2]">
            <Photo src={PHOTOS.heroAfter} className="block size-full" fallback={<div className="size-full bg-tint" />} />
          </div>
        </div>
      </div>
      {/* crop corners */}
      <svg viewBox="0 0 112 132" className="absolute inset-0 size-full text-brand" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2 18V2h16M94 2h16v16M110 114v16H94M18 130H2v-16" />
      </svg>
      {/* the edge of the edit, with the wand on it */}
      <div className="edit-sweep absolute inset-1.5">
        <span className="absolute inset-y-0 left-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_6px_rgb(0_0_0/0.45)]" />
        <span className="absolute left-0 top-[78%] flex size-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-brand text-brand-ink shadow-md ring-2 ring-white">
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <path d="M5 19L14.5 9.5" />
            <path d="M17 3.5v3M17 10v3M12.2 8.2h0M20 8.2h1.5M19.8 5.2l.8-.8M19.8 11.2l.8.8" strokeWidth="1.8" />
          </svg>
        </span>
      </div>
      <svg viewBox="0 0 112 132" className="absolute inset-0 size-full overflow-visible" fill="#FFC94D">
        {[
          [106, 26, 1.25, 0],
          [12, 40, 0.85, 0.12],
          [92, 10, 0.7, 0.24],
        ].map(([x, y, k, delay]) => (
          <g key={x} transform={`translate(${x} ${y}) scale(${k})`}>
            <path d={sparkle} className="edit-sparkle" style={{ animationDelay: `${delay}s` }} />
          </g>
        ))}
      </svg>
    </div>
  );
}

/** Hero art: an edited ID photo next to the original snapshot. */
export function HeroArt() {
  return (
    <div className="relative h-full w-full" aria-hidden="true">
      <div className="absolute right-[30%] top-[6%] w-[46%] rotate-[-5deg] rounded-md bg-paper p-1.5 pb-4 shadow-xl">
        <Photo src={PHOTOS.heroAfter} className="block aspect-[5/6] w-full rounded-sm" fallback={<Person bg="#BFD6F6" className="block aspect-[5/6] w-full rounded-sm" />} />
        <span className="absolute -left-2 -top-3 rotate-[-8deg] rounded bg-amber-200 px-1.5 text-[10px] font-semibold text-amber-950">After</span>
      </div>
      <div className="absolute bottom-[4%] right-[4%] w-[34%] rotate-[6deg] rounded-md bg-paper p-1 pb-3 shadow-lg">
        <Photo src={PHOTOS.heroBefore} className="block aspect-[5/6] w-full rounded-sm" fallback={<Person bg="#D9CBB8" shirt="tee" className="block aspect-[5/6] w-full rounded-sm" />} />
        <span className="absolute -right-1 -top-3 rotate-[6deg] rounded bg-paper px-1.5 text-[10px] font-semibold text-slate-800 shadow">Before</span>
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

/** App mark used in the hero. */
export function AppMark() {
  return (
    <svg width="28" height="28" viewBox="0 0 34 34" aria-hidden="true">
      <rect x="4" y="2" width="26" height="30" rx="5" fill="var(--color-brand)" />
      <rect x="7.5" y="5.5" width="19" height="23" rx="2.5" fill="#DCE8FF" />
      <circle cx="17" cy="14" r="4.6" fill="var(--color-brand)" />
      <path d="M9 28.5c1.4-5.4 4.6-7.4 8-7.4s6.6 2 8 7.4z" fill="var(--color-brand)" />
    </svg>
  );
}
