import { PairRow, SlidePage } from '@/components/DeckPrimitives';

export default function Slide07() {
  return (
    <SlidePage titleEn="Access follows location and group" titleAr="الوصول حسب المحافظة والمجموعة">
      <div className="pair-list">
        <PairRow english="Restricted sessions require approved, verified participants with an assigned governorate." arabic="تتطلب الجلسات المقيّدة مشاركين معتمدين ومتحققًا من بريدهم ومعيّنًا لهم محافظة." />
        <PairRow english="Governorate and selected-group rules both apply; membership in any selected group is enough." arabic="تنطبق قواعد المحافظة والمجموعات المحددة معًا؛ وتكفي العضوية في أي مجموعة محددة." />
        <PairRow english="Sending a session email enables direct link access for that session; forwarded links work too." arabic="يتيح إرسال بريد الجلسة الدخول المباشر إلى رابطها؛ ويظل الرابط صالحًا عند إعادة توجيهه." />
        <PairRow english="Email-only contacts need approval only for restricted sessions." arabic="تحتاج جهات الاتصال البريدية إلى الموافقة في الجلسات المقيّدة فقط." />
      </div>
    </SlidePage>
  );
}
