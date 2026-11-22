import { PairRow, SlidePage } from '@/components/DeckPrimitives';

export default function Slide10() {
  return (
    <SlidePage titleEn="Viewing time for follow-up" titleAr="وقت المشاهدة للمتابعة">
      <div className="pair-list">
        <PairRow english="View recorded time by participant and session." arabic="الاطلاع على وقت المشاهدة المسجل حسب المشارك والجلسة." />
        <PairRow english="Filter viewing records by governorate." arabic="تصفية سجلات المشاهدة حسب المحافظة." />
        <PairRow english="The measure estimates time with the recording page open; it does not confirm playback." arabic="يقدّر القياس مدة بقاء صفحة التسجيل مفتوحة، ولا يؤكد تشغيل الفيديو." />
      </div>
    </SlidePage>
  );
}
