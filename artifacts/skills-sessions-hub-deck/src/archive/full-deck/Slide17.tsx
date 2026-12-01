import { PairRow, SlidePage } from '@/components/DeckPrimitives';

export default function Slide17() {
  return (
    <SlidePage titleEn="Branded Gmail communication" titleAr="تواصل عبر Gmail بهوية المنصة">
      <div className="pair-list">
        <PairRow english="Connect the program Gmail account inside the portal." arabic="ربط حساب Gmail الخاص بالبرنامج من داخل البوابة." />
        <PairRow english="Send bilingual reminders and recording announcements with the Jusoor logo and clear buttons." arabic="إرسال تذكيرات وإعلانات تسجيل ثنائية اللغة مع شعار جسور وأزرار واضحة." />
        <PairRow english="Add CC recipients where supported; CC addresses are visible to recipients." arabic="إضافة مستلمي نسخة عند توفرها؛ وتكون عناوين CC ظاهرة للمستلمين." />
        <PairRow english="Group recipients are sent individually and do not see one another’s addresses." arabic="تُرسل رسائل المجموعة بشكل فردي ولا يرى المستلمون عناوين بعضهم." />
      </div>
    </SlidePage>
  );
}
