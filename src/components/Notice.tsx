import type { ReactNode } from 'react';

type Tone = 'info' | 'warn' | 'danger';
const tones: Record<Tone, string> = {
  info: 'border-brand/40 bg-brand/8',
  warn: 'border-warn/50 bg-warn/10',
  danger: 'border-accent/60 bg-accent/10',
};

export default function Notice({ tone = 'info', children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
  return (
    <div role={tone === 'info' ? 'note' : 'alert'} className={`rounded-2xl border px-4 py-3 text-[15px] leading-snug ${tones[tone]}`}>
      {title && <p className="m-0 mb-1 font-semibold">{title}</p>}
      <div className="m-0">{children}</div>
    </div>
  );
}
