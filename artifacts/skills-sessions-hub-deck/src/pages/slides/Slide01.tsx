import { SlidePage } from '@/components/DeckPrimitives';

export default function Slide01() {
  return (
    <SlidePage
      titleEn="Skills to work Sessions Hub"
      tone="red"
      variant="cover"
      watermark
    >
      <div className="cover-copy">
        <p>A bilingual home for sessions, recordings, and participant coordination.</p>
      </div>
    </SlidePage>
  );
}
