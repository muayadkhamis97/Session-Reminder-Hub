import { PairRow, SlidePage } from '@/components/DeckPrimitives';

export default function Slide13() {
  return (
    <SlidePage titleEn="Review and approve participants" titleAr="مراجعة المشاركين والموافقة عليهم">
      <div className="pair-list">
        <PairRow english="Search participant names and email addresses." arabic="البحث بأسماء المشاركين وعناوين بريدهم." />
        <PairRow english="Assign a governorate before approval or send a fresh access link." arabic="تحديد المحافظة قبل الموافقة أو إرسال رابط دخول جديد." />
        <PairRow english="Use the bilingual CSV template for bulk governorate assignments." arabic="استخدام قالب CSV ثنائي اللغة لتعيين المحافظات دفعة واحدة." />
        <PairRow english="Remove participants when needed." arabic="إزالة المشاركين عند الحاجة." />
      </div>
    </SlidePage>
  );
}
