import { and, eq, inArray, or, sql } from "drizzle-orm";
import {
  db,
  emailGroupContactsTable,
  emailGroupMembersTable,
  type Session,
} from "@workspace/db";

export type SessionAccessParticipant = {
  id: number;
  email: string;
};

export async function getParticipantEmailGroupIds(
  participant: SessionAccessParticipant,
): Promise<Set<number>> {
  const memberships = await db
    .select({
      groupId: emailGroupMembersTable.groupId,
      participantId: emailGroupMembersTable.participantId,
      contactEmail: emailGroupContactsTable.email,
    })
    .from(emailGroupMembersTable)
    .leftJoin(
      emailGroupContactsTable,
      eq(emailGroupMembersTable.contactId, emailGroupContactsTable.id),
    )
    .where(
      or(
        eq(emailGroupMembersTable.participantId, participant.id),
        sql`lower(trim(${emailGroupContactsTable.email})) = lower(trim(${participant.email}))`,
      ),
    );
  const email = participant.email.trim().toLowerCase();
  return new Set(
    memberships
      .filter(
        (membership) =>
          membership.participantId === participant.id ||
          membership.contactEmail?.trim().toLowerCase() === email,
      )
      .map(({ groupId }) => groupId),
  );
}

export function hasSessionEmailGroupAccess(
  participantGroupIds: ReadonlySet<number>,
  session: Pick<Session, "accessEmailGroupIds">,
): boolean {
  const requiredGroupIds = session.accessEmailGroupIds ?? [];
  return (
    requiredGroupIds.length === 0 ||
    requiredGroupIds.some((groupId) => participantGroupIds.has(groupId))
  );
}

export async function participantCanAccessSessionGroups(
  participant: SessionAccessParticipant,
  session: Pick<Session, "accessEmailGroupIds">,
): Promise<boolean> {
  const requiredGroupIds = session.accessEmailGroupIds ?? [];
  if (requiredGroupIds.length === 0) return true;
  const memberships = await db
    .select({
      groupId: emailGroupMembersTable.groupId,
      participantId: emailGroupMembersTable.participantId,
      contactEmail: emailGroupContactsTable.email,
    })
    .from(emailGroupMembersTable)
    .leftJoin(
      emailGroupContactsTable,
      eq(emailGroupMembersTable.contactId, emailGroupContactsTable.id),
    )
    .where(
      and(
        inArray(emailGroupMembersTable.groupId, requiredGroupIds),
        or(
          eq(emailGroupMembersTable.participantId, participant.id),
          sql`lower(trim(${emailGroupContactsTable.email})) = lower(trim(${participant.email}))`,
        ),
      ),
    );
  const email = participant.email.trim().toLowerCase();
  return memberships.some(
    (membership) =>
      requiredGroupIds.includes(membership.groupId) &&
      (membership.participantId === participant.id ||
        membership.contactEmail?.trim().toLowerCase() === email),
  );
}
