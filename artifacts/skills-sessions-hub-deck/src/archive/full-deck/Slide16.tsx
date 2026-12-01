import { PairRow, SlidePage } from '@/components/DeckPrimitives';

const base = import.meta.env.BASE_URL;

export default function Slide16() {
  return (
    <SlidePage titleEn="Recording announcements" titleAr="إعلانات التسجيلات">
      <div className="split-stage">
        <div className="email-preview" aria-label="Branded recording announcement preview">
          <div className="email-preview-head">
            <img src={`${base}jusoor-logo-white.png`} alt="Jusoor" crossOrigin="anonymous" />
          </div>
          <div className="email-button" aria-hidden="true" />
        </div>
        <div className="pair-list">
          <PairRow english="Announce a recording after it is added to a session." arabic="الإعلان عن التسجيل بعد إضافته إلى الجلسة." />
          <PairRow english="Choose email groups; their recipients are added to eligible participants, with duplicates removed." arabic="اختيار مجموعات البريد وإضافتها إلى المشاركين المؤهلين مع إزالة التكرار." />
          <PairRow english="The branded email button takes recipients to the portal." arabic="ينقل زر البريد المصمم بهوية المنصة المستلمين إلى البوابة." />
        </div>
      </div>
    </SlidePage>
  );
}
