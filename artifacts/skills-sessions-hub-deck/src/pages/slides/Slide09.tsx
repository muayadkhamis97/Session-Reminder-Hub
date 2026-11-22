import { PairRow, SlidePage } from '@/components/DeckPrimitives';

export default function Slide09() {
  return (
    <SlidePage titleEn="Recordings stay inside the portal" titleAr="التسجيلات داخل البوابة">
      <div className="split-stage">
        <div className="recording-screen" aria-label="Embedded recording preview">
          <span className="recording-play" aria-hidden="true" />
        </div>
        <div className="pair-list">
          <PairRow english="Admins add a Google Drive recording link; the portal embeds the recording." arabic="يضيف المسؤول رابط تسجيل Google Drive وتعرضه البوابة مضمّنًا." />
          <PairRow english="Participants open recordings from their session page." arabic="يفتح المشاركون التسجيل من صفحة الجلسة." />
          <PairRow english="Announcement emails link to the portal instead of sharing the Drive link." arabic="تقود رسائل الإعلان إلى البوابة بدل مشاركة رابط Drive." />
        </div>
      </div>
    </SlidePage>
  );
}
