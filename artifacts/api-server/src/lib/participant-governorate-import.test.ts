import { describe, expect, it } from "vitest";
import { resolveParticipantGovernorateAssignments } from "./participant-governorate-import";

const people = [
  { id: 3, email: "one@example.com" },
  { id: 4, email: "two@example.com" },
];
const sessions = [
  { cityEn: "Aleppo", cityAr: "حلب" },
  { cityEn: "Damascus", cityAr: "دمشق" },
];

describe("participant governorate spreadsheet assignments", () => {
  it("matches emails without regard to case and accepts Arabic or English location names", () => {
    expect(resolveParticipantGovernorateAssignments([
      { email: " ONE@example.com ", governorate: "حلب" },
      { email: "two@example.com", governorate: " DAMASCUS " },
    ], people, sessions)).toEqual({
      ok: true,
      assignments: [
        { participantId: 3, governorate: "Aleppo" },
        { participantId: 4, governorate: "Damascus" },
      ],
    });
  });
  it("reports missing participants and unavailable locations before any update", () => {
    expect(resolveParticipantGovernorateAssignments([
      { email: "missing@example.com", governorate: "Aleppo" },
      { email: "one@example.com", governorate: "Homs" },
    ], people, sessions)).toEqual({
      ok: false,
      unknownEmails: ["missing@example.com"],
      invalidGovernorates: ["Homs"],
    });
  });
});
