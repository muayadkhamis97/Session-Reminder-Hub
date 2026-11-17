import { and, eq, isNull, or } from "drizzle-orm";
import { db, sessionsTable } from "@workspace/db";
import { findWorkshopZoomLink } from "./workshop-zoom-links";
import { normalizeZoomUrl } from "./zoom-links";

export async function importWorkshopZoomLinks() {
  const sessions = await db.select().from(sessionsTable);
  const result = { updated: 0, alreadySet: 0, unmatched: 0 };
  const key = (session: { cityEn: string | null; titleEn: string }) =>
    JSON.stringify([session.cityEn?.trim().toLowerCase(), session.titleEn.trim().toLowerCase()]);
  const counts = new Map<string, number>();
  for (const session of sessions) {
    const value = key(session);
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  for (const session of sessions) {
    const link = findWorkshopZoomLink(session);
    if (!link) {
      result.unmatched++;
      continue;
    }
    if (session.zoomUrl?.trim()) {
      result.alreadySet++;
      continue;
    }
    // Do not guess if several current sessions have the same governorate/topic.
    if (counts.get(key(session)) !== 1) {
      result.unmatched++;
      continue;
    }
    const updated = await db.update(sessionsTable)
      .set({ zoomUrl: normalizeZoomUrl(link) })
      .where(and(
        eq(sessionsTable.id, session.id),
        or(isNull(sessionsTable.zoomUrl), eq(sessionsTable.zoomUrl, "")),
      ))
      .returning({ id: sessionsTable.id });
    // Conditional update preserves links saved by another admin during import.
    if (updated.length) result.updated++;
    else result.alreadySet++;
  }
  return result;
}
