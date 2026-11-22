import { SequenceStep, SlidePage } from '@/components/DeckPrimitives';

export default function Slide04() {
  return (
    <SlidePage titleEn="A clear path to participant access" titleAr="خطوات واضحة لوصول المشارك">
      <div className="sequence-grid">
        <SequenceStep step="01" english="Register with name and email." arabic="التسجيل بالاسم والبريد الإلكتروني." />
        <SequenceStep step="02" english="Program admins review the request and assign a governorate." arabic="يراجع مسؤولو البرنامج الطلب ويحددون المحافظة." />
        <SequenceStep step="03" english="After approval, the participant receives an access link by email and verifies the address." arabic="بعد الموافقة، يتلقى المشارك رابط الدخول عبر البريد ويتحقق من عنوانه." />
      </div>
    </SlidePage>
  );
}
