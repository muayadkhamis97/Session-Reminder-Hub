import { sql } from "drizzle-orm";
import { participantsTable, sessionsTable } from "@workspace/db";

type TrainingLocation = {
  cityEn?: string | null;
  cityAr?: string | null;
  allGovernorates?: boolean | null;
};

export function canAccessTraining(
  governorate: string | null | undefined,
  training: TrainingLocation,
): boolean {
  const value = governorate?.trim().toLowerCase();
  if (!value) return false;
  return Boolean(
    training.allGovernorates ||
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
      coalesce(${sessionsTable.allGovernorates}, false) = true
      or (
      lower(trim(${participantsTable.governorate})) = lower(trim(${sessionsTable.cityEn}))
      or lower(trim(${participantsTable.governorate})) = lower(trim(${sessionsTable.cityAr}))
      )
    )
  )`;
}
