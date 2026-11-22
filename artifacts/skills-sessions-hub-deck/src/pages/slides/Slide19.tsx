import { PairRow, SlidePage } from '@/components/DeckPrimitives';

export default function Slide19() {
  return (
    <SlidePage titleEn="Manual WhatsApp sharing" titleAr="مشاركة يدوية عبر WhatsApp">
      <div className="message-card">
        <div className="pair-list">
          <PairRow english="Prepare a bilingual session reminder or recording announcement." arabic="إعداد تذكير بالجلسة أو إعلان تسجيل باللغتين." />
          <PairRow english="Review and share the message manually through WhatsApp." arabic="مراجعة الرسالة ومشاركتها يدويًا عبر WhatsApp." />
          <PairRow english="The shared message links to the portal, not the private Drive recording." arabic="يتضمن الرابط إلى البوابة، وليس إلى تسجيل Drive الخاص." />
        </div>
      </div>
    </SlidePage>
  );
}
