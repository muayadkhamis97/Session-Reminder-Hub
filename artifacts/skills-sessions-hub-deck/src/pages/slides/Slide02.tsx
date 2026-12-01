import { PairCard, SlidePage } from '@/components/DeckPrimitives';

export default function Slide02() {
  return (
    <SlidePage titleEn="One platform, two experiences">
      <div className="pair-grid">
        <PairCard
          accent="red"
          english="Participants register, access sessions, and watch recordings."
        />
        <PairCard
          accent="teal"
          english="Admins manage sessions, people, access, and follow-up."
        />
      </div>
    </SlidePage>
  );
}
