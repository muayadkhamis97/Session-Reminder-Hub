import { PairRow, SlidePage } from '@/components/DeckPrimitives';

export default function Slide05() {
  return (
    <SlidePage titleEn="Bilingual by design" titleAr="ثنائية اللغة من البداية">
      <div className="pair-list">
        <PairRow english="Switch between Arabic and English across the portal." arabic="التبديل بين العربية والإنجليزية في البوابة." />
        <PairRow english="Session information and participant guidance follow the selected language." arabic="تظهر معلومات الجلسات والإرشادات باللغة المختارة." />
        <PairRow english="Registration and access instructions are part of the same experience." arabic="التسجيل وتعليمات الدخول ضمن تجربة واحدة." />
      </div>
    </SlidePage>
  );
}
