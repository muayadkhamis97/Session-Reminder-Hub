import { LabelPair, PairRow, SlidePage } from '@/components/DeckPrimitives';

export default function Slide11() {
  return (
    <SlidePage titleEn="A practical admin overview" titleAr="نظرة عملية للمسؤول">
      <div className="pair-list">
        <div className="dashboard-labels">
          <LabelPair english="Participants" arabic="المشاركون" />
          <LabelPair english="Sessions" arabic="الجلسات" />
          <LabelPair english="Recordings" arabic="التسجيلات" />
          <LabelPair english="Upcoming" arabic="القادمة" />
        </div>
        <PairRow english="See participant, session, recording, and upcoming-session counts." arabic="متابعة أعداد المشاركين والجلسات والتسجيلات والجلسات القادمة." />
        <PairRow english="Review upcoming sessions and act on reminder delivery failures." arabic="مراجعة الجلسات القادمة ومعالجة تعثر إرسال التذكيرات." />
        <PairRow english="Move from the overview to session or analytics details." arabic="الانتقال من النظرة العامة إلى تفاصيل الجلسات أو التحليلات." />
      </div>
    </SlidePage>
  );
}
