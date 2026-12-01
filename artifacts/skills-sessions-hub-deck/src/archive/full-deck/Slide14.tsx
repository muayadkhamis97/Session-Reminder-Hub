import { PairRow, SlidePage } from '@/components/DeckPrimitives';

export default function Slide14() {
  return (
    <SlidePage titleEn="Organize reusable email groups" titleAr="تنظيم مجموعات بريد قابلة لإعادة الاستخدام">
      <div className="split-stage">
        <div className="group-preview" aria-label="Email group list and recipient preview">
          <div className="group-preview-sidebar">
            <div className="group-preview-line group-preview-line--selected" />
            <div className="group-preview-line" />
            <div className="group-preview-line" />
            <div className="group-preview-line" />
          </div>
          <div className="group-preview-recipients">
            <div className="group-preview-recipient"><span className="group-preview-dot" /></div>
            <div className="group-preview-recipient"><span className="group-preview-dot" /></div>
            <div className="group-preview-recipient"><span className="group-preview-dot" /></div>
            <div className="group-preview-recipient"><span className="group-preview-dot" /></div>
          </div>
        </div>
        <div className="pair-list">
          <PairRow english="Create named groups of participants and external contacts." arabic="إنشاء مجموعات مسماة من المشاركين وجهات الاتصال الخارجية." />
          <PairRow english="Add recipients individually or paste/upload a CSV list and preview it before saving." arabic="إضافة المستلمين فرديًا أو لصق/رفع قائمة CSV ومعاينتها قبل الحفظ." />
          <PairRow english="Select one, several, or all groups when sending." arabic="تحديد مجموعة واحدة أو عدة مجموعات أو جميع المجموعات عند الإرسال." />
        </div>
      </div>
    </SlidePage>
  );
}
