import { PairRow, SlidePage } from '@/components/DeckPrimitives';

export default function Slide08() {
  return (
    <SlidePage titleEn="Live sessions with controlled Zoom access" titleAr="جلسات مباشرة مع تحكم برابط Zoom">
      <div className="pair-list">
        <PairRow english="Add a Zoom link to session details." arabic="إضافة رابط Zoom إلى تفاصيل الجلسة." />
        <PairRow english="By default, show it five minutes before start and hide it when the session ends." arabic="يظهر افتراضيًا قبل البدء بخمس دقائق ويختفي عند انتهاء الجلسة." />
        <PairRow english="Admins can choose to show it immediately; sessions without an end time keep it hidden." arabic="يمكن للمسؤول إظهاره فورًا؛ وتبقى الجلسات بلا وقت انتهاء مخفية." />
      </div>
    </SlidePage>
  );
}
