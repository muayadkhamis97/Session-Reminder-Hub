import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>,
  update: vi.fn(),
  set: vi.fn(),
  where: vi.fn(),
  returning: vi.fn(),
}));
vi.mock("@workspace/db", async () => {
  const schema = await import("@workspace/db/schema");
  return {
    ...schema,
    db: {
      select: () => ({ from: async () => mocks.rows }),
      update: mocks.update,
    },
  };
});
import { importWorkshopZoomLinks } from "./import-workshop-zoom-links";

describe("workshop Zoom link import", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.rows = [];
    mocks.update.mockReturnValue({ set: mocks.set });
    mocks.set.mockReturnValue({ where: mocks.where });
    mocks.where.mockReturnValue({ returning: mocks.returning });
    mocks.returning.mockResolvedValue([{ id: 1 }]);
  });
  it("fills matching blank links but preserves saved links and unmatched sessions", async () => {
    const session = { cityEn: "Aleppo", titleEn: "CV and LinkedIn Development", sessionDate: "2026-11-15" };
    mocks.rows = [
      { ...session, id: 1, sessionDate: "2026-11-30", zoomUrl: null },
      { ...session, id: 2, titleEn: "Entrepreneurship", zoomUrl: "https://zoom.us/j/999" },
      { ...session, id: 3, titleEn: "Unknown workshop", zoomUrl: null },
    ];
    expect(await importWorkshopZoomLinks()).toEqual({ updated: 1, alreadySet: 1, unmatched: 1 });
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.set).toHaveBeenCalledWith({ zoomUrl: expect.stringContaining("/j/85122228326?") });
    expect(mocks.set.mock.calls[0][0]).not.toHaveProperty("sessionDate");
  });
  it("does not report a concurrent administrator change as overwritten", async () => {
    mocks.rows = [{ id: 1, cityEn: "Aleppo", titleEn: "CV and LinkedIn Development", sessionDate: "2026-11-15", zoomUrl: null }];
    mocks.returning.mockResolvedValue([]);
    expect(await importWorkshopZoomLinks()).toEqual({ updated: 0, alreadySet: 1, unmatched: 0 });
  });
  it("leaves ambiguous repeated workshops for an administrator to edit manually", async () => {
    const session = { cityEn: "Aleppo", titleEn: "CV and LinkedIn Development", zoomUrl: null };
    mocks.rows = [
      { ...session, id: 1, sessionDate: "2026-11-15" },
      { ...session, id: 2, sessionDate: "2026-11-20" },
    ];
    expect(await importWorkshopZoomLinks()).toEqual({ updated: 0, alreadySet: 0, unmatched: 2 });
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
