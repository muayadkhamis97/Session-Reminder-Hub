import { sql } from "drizzle-orm";
import {
  emailGroupContactsTable,
  emailGroupMembersTable,
  participantsTable,
  sessionsTable,
} from "@workspace/db";

type TrainingLocation = {
  cityEn?: string | null;
  cityAr?: string | null;
  allGovernorates?: boolean | null;
  targetGovernorates?: string[] | null;
};

export function canAccessTraining(
  governorate: string | null | undefined,
  training: TrainingLocation,
): boolean {
  const value = governorate?.trim().toLowerCase();
  if (!value) return false;
  const targetGovernorates = training.targetGovernorates ?? [];
  if (targetGovernorates.length) {
    return Boolean(
      training.allGovernorates ||
        targetGovernorates.some((target) => target.trim().toLowerCase() === value),
    );
  }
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
        coalesce(cardinality(${sessionsTable.targetGovernorates}), 0) > 0
        and exists (
          select 1
          from unnest(${sessionsTable.targetGovernorates}) as target(governorate)
          where lower(trim(target.governorate)) = lower(trim(${participantsTable.governorate}))
        )
      )
      or (
        coalesce(cardinality(${sessionsTable.targetGovernorates}), 0) = 0
        and (
          lower(trim(${participantsTable.governorate})) = lower(trim(${sessionsTable.cityEn}))
          or lower(trim(${participantsTable.governorate})) = lower(trim(${sessionsTable.cityAr}))
        )
      )
    )
  )`;
}

/** Group access is additive to the session governorate rule; an empty list keeps legacy access. */
export function sessionEmailGroupMatchSql() {
  return sql`(
    coalesce(cardinality(${sessionsTable.accessEmailGroupIds}), 0) = 0
    or exists (
      select 1
      from ${emailGroupMembersTable}
      left join ${emailGroupContactsTable}
        on ${emailGroupContactsTable.id} = ${emailGroupMembersTable.contactId}
      where ${emailGroupMembersTable.groupId} = any(${sessionsTable.accessEmailGroupIds})
        and (
          ${emailGroupMembersTable.participantId} = ${participantsTable.id}
          or lower(trim(${emailGroupContactsTable.email})) = lower(trim(${participantsTable.email}))
        )
    )
  )`;
}

export function sessionAudienceMatchSql() {
  return sql`(${governorateMatchSql()} and ${sessionEmailGroupMatchSql()})`;
}
