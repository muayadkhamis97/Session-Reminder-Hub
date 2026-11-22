import { PairCard, SlidePage } from '@/components/DeckPrimitives';

export default function Slide02() {
  return (
    <SlidePage titleEn="One platform for the session journey" titleAr="منصة واحدة لمسار الجلسة">
      <div className="pair-grid">
        <PairCard
          accent="red"
          english="Coordinate session access, communication, and recordings in one portal."
          arabic="إدارة الوصول إلى الجلسات والتواصل والتسجيلات من بوابة واحدة."
        />
        <PairCard
          accent="teal"
          english="Support participants and program administrators."
          arabic="خدمة المشاركين ومسؤولي البرنامج."
        />
      </div>
    </SlidePage>
  );
}
