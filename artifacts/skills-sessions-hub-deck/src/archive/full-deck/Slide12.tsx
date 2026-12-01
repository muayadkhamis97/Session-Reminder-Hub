import { PairRow, SlidePage } from '@/components/DeckPrimitives';

export default function Slide12() {
  return (
    <SlidePage titleEn="Manage the session calendar" titleAr="إدارة جدول الجلسات">
      <div className="pair-list">
        <PairRow english="Create, edit, and remove sessions." arabic="إنشاء الجلسات وتعديلها وحذفها." />
        <PairRow english="Import the workshop schedule while keeping existing sessions unchanged." arabic="استيراد جدول الورش مع الحفاظ على الجلسات الموجودة." />
        <PairRow english="Choose among Aleppo, Damascus, Rural Damascus, and Homs." arabic="الاختيار من حلب ودمشق وريف دمشق وحمص." />
        <PairRow english="Set access groups, public-link access, Zoom visibility, reminders, and recording details." arabic="تحديد مجموعات الوصول وفتح الرابط العام وظهور Zoom والتذكيرات وتفاصيل التسجيل." />
      </div>
    </SlidePage>
  );
}
