import type { Session } from "@workspace/api-client-react";
import { PORTAL_GOVERNORATES } from "@/lib/governorates";

const TIME_ZONE = "Asia/Damascus";

type SessionScheduleFields = Pick<Session, "sessionDate" | "startTime" | "endTime" | "startsAt">;

function sessionDateValue(session: SessionScheduleFields): string | null {
  if (session.sessionDate) return session.sessionDate;
  if (!session.startsAt) return null;

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(session.startsAt));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function sessionStartTime(session: SessionScheduleFields): string | null {
  if (session.startTime) return session.startTime.slice(0, 5);
  if (!session.startsAt) return null;

  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(session.startsAt));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("hour")}:${part("minute")}`;
}

function formatTime(date: string, time: string, language: "en" | "ar"): string {
  const dateTime = new Date(`${date}T${time}:00+03:00`);
  return new Intl.DateTimeFormat(language === "ar" ? "ar" : "en", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: TIME_ZONE,
  }).format(dateTime);
}

export function getSessionDateKey(session: Session): string {
  return sessionDateValue(session) ?? "";
}

export function getSessionSortTime(session: Session): number {
  const date = sessionDateValue(session);
  if (!date) return 0;
  const time = sessionStartTime(session);
  return Date.parse(`${date}T${time ?? "12:00"}:00+03:00`);
}

export function isSessionPast(session: Session, now = new Date()): boolean {
  const date = sessionDateValue(session);
  if (!date) return false;
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  if (date < today) return true;
  if (date > today) return false;

  const startTime = sessionStartTime(session);
  return startTime ? getSessionSortTime(session) < now.getTime() : false;
}

export function getZoomAvailabilityWindow(
  session: Pick<Session, "sessionDate" | "startTime" | "endTime" | "startsAt">,
): { opensAt: number; endsAt: number } | null {
  const date = sessionDateValue(session);
  const endTime = session.endTime?.slice(0, 5);
  if (!date || !endTime) return null;

  const startTime = sessionStartTime(session);
  const startsAt = session.startsAt
    ? Date.parse(session.startsAt)
    : startTime
      ? Date.parse(`${date}T${startTime}:00+03:00`)
      : Number.NaN;
  const endsAt = Date.parse(`${date}T${endTime}:00+03:00`);
  if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt) || endsAt <= startsAt) {
    return null;
  }

  return { opensAt: startsAt - 5 * 60_000, endsAt };
}

export function isZoomLinkVisible(session: Session, now = Date.now()): boolean {
  if (!session.zoomUrl) return false;
  const window = getZoomAvailabilityWindow(session);
  return Boolean(
    window &&
      (session.showZoomLinkImmediately || now >= window.opensAt) &&
      now < window.endsAt,
  );
}

export function formatSessionSchedule(session: Session, language: "en" | "ar"): string {
  const date = sessionDateValue(session);
  if (!date) return language === "ar" ? "التاريخ سيُحدّد لاحقًا" : "Date to be confirmed";

  const dateValue = new Date(`${date}T12:00:00+03:00`);
  const formattedDate = new Intl.DateTimeFormat(language === "ar" ? "ar" : "en", {
    dateStyle: "full",
    timeZone: TIME_ZONE,
  }).format(dateValue);
  const startTime = sessionStartTime(session);
  if (!startTime) return formattedDate;

  const endTime = session.endTime?.slice(0, 5);
  return `${formattedDate} · ${formatTime(date, startTime, language)}${
    endTime ? `–${formatTime(date, endTime, language)}` : ""
  }`;
}

export function getSessionCity(session: Session, language: "en" | "ar"): string {
  if (session.targetGovernorates?.length > 1) {
    return session.targetGovernorates
      .map((target) => {
        const location = PORTAL_GOVERNORATES.find(
          (governorate) => governorate.en.toLocaleLowerCase() === target.trim().toLocaleLowerCase(),
        );
        return language === "ar" ? location?.ar ?? target : location?.en ?? target;
      })
      .join(language === "ar" ? "، " : ", ");
  }
  return (language === "ar" ? session.cityAr : session.cityEn) ?? "";
}

export function getSessionDeliveryType(session: Session, language: "en" | "ar"): string {
  if (session.deliveryType === "online") {
    return language === "ar" ? "عن بُعد" : "Online";
  }
  if (session.deliveryType === "in-person") {
    return language === "ar" ? "حضوري" : "In person";
  }
  return "";
}

export function getSessionVenue(session: Session, language: "en" | "ar"): string {
  return (language === "ar" ? session.venueAr : session.venueEn) ?? "";
}
