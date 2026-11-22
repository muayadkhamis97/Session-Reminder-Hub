import { SequenceStep, SlidePage } from '@/components/DeckPrimitives';

export default function Slide20() {
  return (
    <SlidePage
      titleEn="One connected workflow"
      titleAr="مسار عمل متكامل"
      tone="red"
      variant="closing"
      watermark
    >
      <div className="workflow-grid">
        <SequenceStep step="01" english="Create a session and set its location and access groups." arabic="إنشاء الجلسة وتحديد موقعها ومجموعات الوصول." />
        <SequenceStep step="02" english="Review registrations, assign governorates, and approve participants." arabic="مراجعة التسجيلات وتعيين المحافظات والموافقة على المشاركين." />
        <SequenceStep step="03" english="Send reminders, host the live session, and publish the recording." arabic="إرسال التذكيرات وعقد الجلسة المباشرة ونشر التسجيل." />
        <SequenceStep step="04" english="Review viewing records and follow up with the community." arabic="مراجعة سجلات المشاهدة ومتابعة المجتمع." />
      </div>
    </SlidePage>
  );
}
