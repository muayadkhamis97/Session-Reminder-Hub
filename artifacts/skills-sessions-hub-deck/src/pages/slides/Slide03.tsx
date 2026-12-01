import { PairRow, SlidePage } from '@/components/DeckPrimitives';

const base = import.meta.env.BASE_URL;

export default function Slide03() {
  return (
    <SlidePage titleEn="The participant experience">
      <div className="screenshot-content">
        <img
          src={`${base}portal-home.jpg`}
          alt="Participant portal home page with registration form"
          crossOrigin="anonymous"
          className="product-screenshot"
        />
        <div className="screenshot-copy">
          <PairRow
            english="Request access, then find eligible sessions and recordings in one place."
          />
          <PairRow
            english="The portal supports Arabic and English."
          />
        </div>
      </div>
    </SlidePage>
  );
}
