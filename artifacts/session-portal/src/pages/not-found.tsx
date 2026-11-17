import { ArrowLeft, ArrowRight, FileQuestion } from 'lucide-react';
import { Link } from 'wouter';

type NotFoundProps = {
  language: 'en' | 'ar';
};

export default function NotFound({ language }: NotFoundProps) {
  const isArabic = language === 'ar';
  const ReturnArrow = isArabic ? ArrowLeft : ArrowRight;

  return (
    <main
      className="mx-auto flex min-h-[58vh] max-w-[1120px] items-center justify-center px-5 py-14 md:px-10"
      data-testid="page-not-found"
    >
      <section
        aria-labelledby="not-found-title"
        className="relative w-full max-w-3xl overflow-hidden rounded-[1.75rem] border border-border bg-card px-6 py-12 text-center shadow-[0_24px_80px_-48px_hsl(0_0%_0%/.35)] sm:px-12 sm:py-16"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full border border-primary/10"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-8 -top-12 h-48 w-48 rounded-full border border-primary/10"
        />
        <div className="relative mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-secondary text-primary">
          <FileQuestion size={24} />
        </div>
        <p className="relative mt-6 text-[11px] font-semibold uppercase tracking-[.2em] text-primary">
          404 · {isArabic ? 'الصفحة غير موجودة' : 'Page not found'}
        </p>
        <h1
          id="not-found-title"
          className={`relative mt-3 text-3xl font-semibold tracking-[-.05em] text-foreground sm:text-4xl ${isArabic ? 'font-arabic leading-relaxed' : ''}`}
          data-testid="text-not-found-title"
        >
          {isArabic ? 'لم نتمكن من العثور على هذه الصفحة' : 'We couldn’t find that page'}
        </h1>
        <p
          className={`relative mx-auto mt-4 max-w-xl text-sm leading-7 text-muted-foreground ${isArabic ? 'font-arabic' : ''}`}
          data-testid="text-not-found-description"
        >
          {isArabic
            ? 'ربما انتقلت الصفحة أو كُتب العنوان بطريقة غير صحيحة. يمكنك العودة إلى بوابة مهارات للعمل.'
            : 'The page may have moved, or the address may be incorrect. You can return to the Skills to work Sessions Hub.'}
        </p>
        <Link
          href="/"
          className={`portal-button relative mt-8 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground no-underline ${isArabic ? 'font-arabic' : ''}`}
          data-testid="link-return-home"
        >
          {isArabic ? 'العودة إلى البوابة' : 'Back to the portal'}
          <ReturnArrow size={16} aria-hidden="true" />
        </Link>
      </section>
    </main>
  );
}
