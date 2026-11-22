import { PairRow, SlidePage } from '@/components/DeckPrimitives';

export default function Slide06() {
  return (
    <SlidePage titleEn="Upcoming sessions and recordings" titleAr="الجلسات القادمة والتسجيلات">
      <div className="pair-list">
        <PairRow english="Upcoming sessions and recorded sessions appear in separate sections." arabic="تظهر الجلسات القادمة والتسجيلات في قسمين منفصلين." />
        <PairRow english="Session pages show the schedule, description, location, format, and venue when provided." arabic="تعرض صفحات الجلسات الموعد والوصف والموقع وطريقة الحضور والمكان عند توفرها." />
        <PairRow english="Portal times use Damascus time." arabic="تعتمد البوابة توقيت دمشق." />
      </div>
    </SlidePage>
  );
}
