import { PairRow, SlidePage } from '@/components/DeckPrimitives';

export default function Slide05() {
  return (
    <SlidePage titleEn="Admin tools and outreach">
      <div className="pair-list">
        <PairRow
          english="Choose one or more governorates: Aleppo, Damascus, Rural Damascus, and Homs."
        />
        <PairRow
          english="Add email groups, schedule reminders, announce recordings, and share WhatsApp messages manually."
        />
      </div>
    </SlidePage>
  );
}
