export type GovernorateAssignmentRow = { email: string; governorate: string };
export type ImportParticipantRow = { id: number; email: string };
export type ImportSessionLocation = { cityEn: string | null; cityAr: string | null };

export function resolveParticipantGovernorateAssignments(
  assignments: GovernorateAssignmentRow[],
  participants: ImportParticipantRow[],
  sessions: ImportSessionLocation[],
) {
  const normalize = (value: string) => value.trim().toLocaleLowerCase();
  const participantsByEmail = new Map(
    participants.map((person) => [normalize(person.email), person]),
  );
  const governorates = new Map<string, string>();
  for (const session of sessions) {
    const canonical = session.cityEn?.trim() || session.cityAr?.trim();
    if (!canonical) continue;
    governorates.set(normalize(canonical), canonical);
    if (session.cityEn?.trim()) governorates.set(normalize(session.cityEn), canonical);
    if (session.cityAr?.trim()) governorates.set(normalize(session.cityAr), canonical);
  }
  const unknownEmails = assignments
    .filter((row) => !participantsByEmail.has(normalize(row.email)))
    .map((row) => row.email);
  const invalidGovernorates = assignments
    .filter((row) => !governorates.has(normalize(row.governorate)))
    .map((row) => row.governorate);
  if (unknownEmails.length || invalidGovernorates.length) {
    return { ok: false as const, unknownEmails, invalidGovernorates };
  }
  return {
    ok: true as const,
    assignments: assignments.map((row) => ({
      participantId: participantsByEmail.get(normalize(row.email))!.id,
      governorate: governorates.get(normalize(row.governorate))!,
    })),
  };
}
