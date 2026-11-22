import { PairRow, SlidePage } from '@/components/DeckPrimitives';

export default function Slide15() {
  return (
    <SlidePage titleEn="Scheduled reminders" titleAr="التذكيرات المجدولة">
      <div className="pair-list">
        <PairRow english="Choose a reminder lead time before each session." arabic="اختيار موعد إرسال التذكير قبل الجلسة." />
        <PairRow english="Send to eligible participants and optionally add selected email groups." arabic="الإرسال إلى المشاركين المؤهلين مع إمكانية إضافة مجموعات بريد محددة." />
        <PairRow english="Review delivery status and retry failed reminders." arabic="مراجعة حالة التسليم وإعادة إرسال التذكيرات المتعثرة." />
      </div>
    </SlidePage>
  );
}
