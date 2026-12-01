import { PairRow, SlidePage } from '@/components/DeckPrimitives';

const base = import.meta.env.BASE_URL;

export default function Slide04() {
  return (
    <SlidePage titleEn="Sessions in one place">
      <div className="screenshot-content">
        <img
          src={`${base}session-detail.jpg`}
          alt="Session detail page with schedule, location, and recording area"
          crossOrigin="anonymous"
          className="product-screenshot product-screenshot--session"
        />
        <div className="screenshot-copy">
          <PairRow
            english="Session pages show the schedule, city, and format."
          />
          <PairRow
            english="A sent session email enables direct access for anyone with that link."
          />
          <PairRow
            english="Zoom and recordings appear there when available."
          />
        </div>
      </div>
    </SlidePage>
  );
}
