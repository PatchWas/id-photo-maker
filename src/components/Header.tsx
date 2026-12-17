import { t, lang } from '../i18n';

interface Props {
  step: number;
  maxStep: number;
  onStep: (i: number) => void;
  onToggleLang: () => void;
}

export default function Header({ step, maxStep, onStep, onToggleLang }: Props) {
  return (
    <header className="bg-band text-white">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 pb-4 pt-5 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
          <h1 className="m-0 flex items-center gap-3 text-3xl font-bold sm:text-4xl">
            <IdIcon />
            {t.appName}
          </h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="m-0 flex items-center gap-2 text-sm text-white/90">
              <LockIcon />
              {t.privacy}
            </p>
            <button
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-white/40 px-4 text-sm font-semibold text-white hover:bg-white/15"
              onClick={onToggleLang}
              aria-label={t.switchLanguageLabel}
              title={t.switchLanguageLabel}
              lang={lang === 'th' ? 'en' : 'th'}
            >
              <GlobeIcon />
              {t.switchLanguage}
            </button>
          </div>
        </div>
        <ol className="m-0 grid list-none grid-cols-5 gap-1.5 p-0" aria-label={t.stepsLabel}>
          {t.steps.map((label, i) => {
            const state = i === step ? 'current' : i <= maxStep ? 'done' : 'todo';
            return (
              <li key={label}>
                <button
                  className={`flex min-h-11 w-full flex-col items-start justify-center rounded-lg px-2 text-left text-xs font-medium sm:flex-row sm:items-center sm:justify-start sm:gap-2 sm:text-sm ${
                    state === 'current' ? 'bg-white text-band' : state === 'done' ? 'bg-white/15 text-white hover:bg-white/25' : 'bg-white/5 text-white/60'
                  }`}
                  disabled={i > maxStep}
                  aria-current={state === 'current' ? 'step' : undefined}
                  aria-label={`${i + 1}. ${label}`}
                  onClick={() => onStep(i)}
                >
                  <span className="font-display text-base font-bold">{i + 1}</span>
                  <span className="hidden truncate min-[480px]:inline">{label}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </header>
  );
}

function IdIcon() {
  return (
    <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">
      <rect x="4" y="2" width="26" height="30" rx="3" fill="#fff" />
      <rect x="7" y="5" width="20" height="24" rx="1.5" fill="#cfe0ff" />
      <circle cx="17" cy="14" r="5" fill="#2563c9" />
      <path d="M8 29c1.5-6 5-8 9-8s7.5 2 9 8z" fill="#2563c9" />
    </svg>
  );
}

function GlobeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
      <rect x="3" y="7" width="10" height="7" rx="1.5" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
    </svg>
  );
}
