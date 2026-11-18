import { describe, expect, it } from "vitest";
import {
  getZoomAvailabilityWindow,
  isParticipantZoomVisible,
  type ZoomSessionSchedule,
} from "./zoom-availability";

const session: ZoomSessionSchedule = {
  zoomUrl: "https://us02web.zoom.us/j/example",
  sessionDate: "2026-11-17",
  startTime: "15:00:00",
  endTime: "16:00:00",
  startsAt: new Date("2026-11-17T12:00:00.000Z"),
};

describe("participant Zoom-link availability", () => {
  it("opens the link five minutes before the session", () => {
    expect(
      isParticipantZoomVisible(session, new Date("2026-11-17T11:54:59.999Z")),
    ).toBe(false);
    expect(
      isParticipantZoomVisible(session, new Date("2026-11-17T11:55:00.000Z")),
    ).toBe(true);
  });

  it("shows the link immediately when the admin enables early visibility", () => {
    expect(
      isParticipantZoomVisible(
        { ...session, showZoomLinkImmediately: true },
        new Date("2026-11-17T10:00:00.000Z"),
      ),
    ).toBe(true);
    expect(
      isParticipantZoomVisible(
        { ...session, showZoomLinkImmediately: true },
        new Date("2026-11-17T13:00:00.000Z"),
      ),
    ).toBe(false);
  });

  it("keeps early visibility disabled by default", () => {
    expect(
      isParticipantZoomVisible(
        session,
        new Date("2026-11-17T10:00:00.000Z"),
      ),
    ).toBe(false);
  });

  it("keeps the link during the session and removes it at the end", () => {
    expect(
      isParticipantZoomVisible(session, new Date("2026-11-17T12:59:59.999Z")),
    ).toBe(true);
    expect(
      isParticipantZoomVisible(session, new Date("2026-11-17T13:00:00.000Z")),
    ).toBe(false);
  });

  it("keeps the link hidden when an end time is missing", () => {
    expect(
      getZoomAvailabilityWindow({ ...session, endTime: null }),
    ).toBeNull();
    expect(
      isParticipantZoomVisible(
        { ...session, endTime: null, showZoomLinkImmediately: true },
        new Date("2026-11-17T12:00:00.000Z"),
      ),
    ).toBe(false);
  });

  it("keeps the link hidden when no meeting URL is configured", () => {
    expect(
      isParticipantZoomVisible(
        { ...session, zoomUrl: null },
        new Date("2026-11-17T12:00:00.000Z"),
      ),
    ).toBe(false);
  });
});
