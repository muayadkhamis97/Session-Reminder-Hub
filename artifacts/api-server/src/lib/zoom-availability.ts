const SESSION_TIME_ZONE = "Asia/Damascus";
const ZOOM_OPEN_MINUTES = 5;

export type ZoomSessionSchedule = {
  zoomUrl: string | null;
  showZoomLinkImmediately?: boolean;
  startsAt: Date | null;
  sessionDate: string | null;
  startTime: string | null;
  endTime: string | null;
};

export type ZoomAvailabilityWindow = {
  opensAt: Date;
  endsAt: Date;
};

function dateFromStart(start: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SESSION_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(start);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function parseDamascusTime(date: string, time: string | null): Date | null {
  if (!time || !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time)) {
    return null;
  }
  const parsed = new Date(`${date}T${time.slice(0, 5)}:00+03:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function getZoomAvailabilityWindow(
  session: Pick<ZoomSessionSchedule, "startsAt" | "sessionDate" | "startTime" | "endTime">,
): ZoomAvailabilityWindow | null {
  const sessionDate =
    session.sessionDate ??
    (session.startsAt ? dateFromStart(session.startsAt) : null);
  if (!sessionDate || !session.endTime) return null;

  const startsAt =
    session.startsAt ?? parseDamascusTime(sessionDate, session.startTime);
  const endsAt = parseDamascusTime(sessionDate, session.endTime);
  if (!startsAt || !endsAt || endsAt <= startsAt) return null;

  return {
    opensAt: new Date(startsAt.getTime() - ZOOM_OPEN_MINUTES * 60_000),
    endsAt,
  };
}

export function isParticipantZoomVisible(
  session: ZoomSessionSchedule,
  now = new Date(),
): boolean {
  if (!session.zoomUrl) return false;
  const window = getZoomAvailabilityWindow(session);
  return Boolean(
    window &&
    (session.showZoomLinkImmediately || now >= window.opensAt) &&
    now < window.endsAt,
  );
}
