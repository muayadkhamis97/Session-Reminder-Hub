import type { ReactNode } from 'react';

const base = import.meta.env.BASE_URL;

type SlidePageProps = {
  titleEn: string;
  titleAr?: string;
  tone?: 'light' | 'red';
  variant?: 'standard' | 'cover' | 'closing';
  watermark?: boolean;
  children: ReactNode;
};

export function SlidePage({
  titleEn,
  titleAr,
  tone = 'light',
  variant = 'standard',
  watermark = false,
  children,
}: SlidePageProps) {
  const toneClass = tone === 'red' ? 'page-stage--red' : '';
  const variantClass = variant === 'standard' ? '' : `page-stage--${variant}`;

  return (
    <div className={`page-stage w-screen h-screen overflow-hidden relative ${toneClass} ${variantClass}`}>
      {watermark && (
        <img
          src={`${base}jusoor-mark.png`}
          alt=""
          aria-hidden="true"
          crossOrigin="anonymous"
          className="jusoor-watermark"
        />
      )}
      <div className="brand-plaque">
        <img
          src={`${base}jusoor-logo-white.png`}
          alt="Jusoor"
          crossOrigin="anonymous"
          className="brand-logo"
        />
      </div>
      <header className="page-title">
        <h1 className="page-title-en" dir="ltr">{titleEn}</h1>
        {titleAr && (
          <>
            <span className="page-title-separator" aria-hidden="true">|</span>
            <h1 className="page-title-ar" dir="rtl">{titleAr}</h1>
          </>
        )}
      </header>
      <main className="page-content">{children}</main>
    </div>
  );
}

type BilingualCopyProps = {
  english: string;
  arabic?: string;
  accent?: 'red' | 'teal';
};

export function PairRow({ english, arabic }: BilingualCopyProps) {
  return (
    <div className={`pair-row ${arabic ? '' : 'pair-row--english'}`}>
      <p dir="ltr">{english}</p>
      {arabic && (
        <>
          <span className="pair-divider" aria-hidden="true">/</span>
          <p className="arabic-copy" dir="rtl">{arabic}</p>
        </>
      )}
    </div>
  );
}

export function PairCard({ english, arabic, accent }: BilingualCopyProps) {
  const accentClass = accent ? `pair-card--${accent}` : '';

  return (
    <div className={`pair-card ${accentClass} ${arabic ? '' : 'pair-card--english'}`}>
      <p dir="ltr">{english}</p>
      {arabic && (
        <>
          <span className="pair-divider" aria-hidden="true">/</span>
          <p className="arabic-copy" dir="rtl">{arabic}</p>
        </>
      )}
    </div>
  );
}

type SequenceStepProps = BilingualCopyProps & { step: string };

export function SequenceStep({ step, english, arabic }: SequenceStepProps) {
  return (
    <div className="sequence-step">
      <span className="sequence-number">{step}</span>
      <div className={`sequence-copy ${arabic ? '' : 'sequence-copy--english'}`}>
        <p dir="ltr">{english}</p>
        {arabic && (
          <>
            <span className="pair-divider" aria-hidden="true">/</span>
            <p className="arabic-copy" dir="rtl">{arabic}</p>
          </>
        )}
      </div>
    </div>
  );
}

type LabelPairProps = { english: string; arabic: string };

export function LabelPair({ english, arabic }: LabelPairProps) {
  return (
    <div className="dashboard-label">
      <span>{english}</span>
      <span className="dashboard-divider" aria-hidden="true">/</span>
      <span className="arabic-copy" dir="rtl">{arabic}</span>
    </div>
  );
}
