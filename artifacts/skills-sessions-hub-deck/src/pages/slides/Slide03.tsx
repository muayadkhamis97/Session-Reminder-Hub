import { PairCard, SlidePage } from '@/components/DeckPrimitives';

export default function Slide03() {
  return (
    <SlidePage titleEn="Two connected experiences" titleAr="تجربتان متكاملتان">
      <div className="pair-grid">
        <PairCard
          accent="red"
          english="Participants request access, find eligible sessions, and watch recordings."
          arabic="يطلب المشاركون الوصول ويطّلعون على الجلسات المتاحة ويشاهدون التسجيلات."
        />
        <PairCard
          accent="teal"
          english="Administrators manage sessions, participants, communications, and viewing reports."
          arabic="يدير المسؤولون الجلسات والمشاركين والتواصل وتقارير المشاهدة."
        />
      </div>
    </SlidePage>
  );
}
