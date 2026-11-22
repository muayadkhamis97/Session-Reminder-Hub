import { SlidePage } from '@/components/DeckPrimitives';

export default function Slide01() {
  return (
    <SlidePage
      titleEn="Skills to work Sessions Hub"
      titleAr="منصة مهارات للعمل"
      tone="red"
      variant="cover"
      watermark
    >
      <div className="cover-copy">
        <p>A bilingual home for sessions, recordings, and participant coordination.</p>
        <p className="arabic-copy" dir="rtl">مساحة ثنائية اللغة للجلسات والتسجيلات وتنسيق المشاركين.</p>
      </div>
    </SlidePage>
  );
}
