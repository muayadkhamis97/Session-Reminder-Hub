import { PairRow, SlidePage } from '@/components/DeckPrimitives';

export default function Slide18() {
  return (
    <SlidePage titleEn="Invitation-based team access" titleAr="وصول الفريق عبر الدعوات">
      <div className="pair-list">
        <PairRow english="Invite administrators by email." arabic="دعوة المسؤولين عبر البريد الإلكتروني." />
        <PairRow english="Retry an invitation or remove staff access." arabic="إعادة إرسال الدعوة أو إزالة صلاحية الموظف." />
        <PairRow english="The team workspace is not open to public sign-up." arabic="مساحة الفريق غير متاحة للتسجيل العام." />
      </div>
    </SlidePage>
  );
}
