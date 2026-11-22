import { PairRow, SlidePage } from '@/components/DeckPrimitives';

export default function Slide07() {
  return (
    <SlidePage titleEn="Access follows location and group" titleAr="الوصول حسب المحافظة والمجموعة">
      <div className="pair-list">
        <PairRow english="A participant must be approved, email-verified, and assigned a governorate." arabic="يجب أن يكون المشارك معتمدًا ومتحققًا من بريده ومُسندًا إلى محافظة." />
        <PairRow english="Session access follows its governorate rule and any selected email groups." arabic="يخضع الوصول إلى الجلسة لقاعدة المحافظة ومجموعات البريد المحددة." />
        <PairRow english="Membership in any selected group is sufficient; admins can select all groups." arabic="تكفي العضوية في أي مجموعة محددة، ويمكن للمسؤول تحديد جميع المجموعات." />
        <PairRow english="Email-only contacts must register and be approved before viewing." arabic="على جهات الاتصال البريدية التسجيل والحصول على الموافقة قبل المشاهدة." />
      </div>
    </SlidePage>
  );
}
