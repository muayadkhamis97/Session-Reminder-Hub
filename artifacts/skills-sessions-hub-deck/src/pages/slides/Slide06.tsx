import { SequenceStep, SlidePage } from '@/components/DeckPrimitives';

export default function Slide06() {
  return (
    <SlidePage
      titleEn="One connected workflow"
      tone="red"
      variant="closing"
      watermark
    >
      <div className="workflow-grid">
        <SequenceStep step="01" english="Create a session." />
        <SequenceStep step="02" english="Set locations and groups." />
        <SequenceStep step="03" english="Send reminders and share recordings." />
        <SequenceStep step="04" english="Review participation and follow up." />
      </div>
    </SlidePage>
  );
}
