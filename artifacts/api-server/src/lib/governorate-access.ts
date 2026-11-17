import { sql } from "drizzle-orm";
import { participantsTable, sessionsTable } from "@workspace/db";

type TrainingLocation = { cityEn?: string | null; cityAr?: string | null };

export function canAccessTraining(
  governorate: string | null | undefined,
  training: TrainingLocation,
): boolean {
  const value = governorate?.trim().toLowerCase();
  return Boolean(
    value &&
      [training.cityEn, training.cityAr].some(
        (city) => city?.trim().toLowerCase() === value,
      ),
  );
}

/** Missing assignments and missing training locations must never grant access. */
export function governorateMatchSql() {
  return sql`(
    nullif(lower(trim(${participantsTable.governorate})), '') is not null
    and (
      lower(trim(${participantsTable.governorate})) = lower(trim(${sessionsTable.cityEn}))
      or lower(trim(${participantsTable.governorate})) = lower(trim(${sessionsTable.cityAr}))
    )
  )`;
}
