import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";

const { mockPrisma, mockRequireStaffOrAdmin, mockCanAccessJob, mockVerifyCsrf } =
  vi.hoisted(() => ({
    mockRequireStaffOrAdmin: vi.fn(),
    mockCanAccessJob: vi.fn(),
    mockVerifyCsrf: vi.fn().mockResolvedValue(true),
    mockPrisma: {
      job: { findUnique: vi.fn(), update: vi.fn() },
      jobPhoto: { count: vi.fn() },
      jobStatusHistory: { create: vi.fn() },
      booking: { update: vi.fn() },
      lead: { update: vi.fn() },
      timesheet: { create: vi.fn() },
      auditLog: { create: vi.fn() },
      $transaction: vi.fn(),
    },
  }));

vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/auth", () => ({
  requireStaffOrAdmin: mockRequireStaffOrAdmin,
  canUserAccessJob: mockCanAccessJob,
  verifyCsrfRequest: mockVerifyCsrf,
}));
vi.mock("@/lib/conversion-events", () => ({
  dispatchConversionEvent: vi.fn().mockResolvedValue(undefined),
}));

import { JobPhotoGateError, transitionJobStatus } from "@/lib/job-service";
import { POST as finishJobRoute } from "@/app/api/jobs/[id]/finish/route";
import { stripExifAndNormalizeImage } from "@/lib/storage";

describe("Job completion BEFORE/AFTER photo hard rule & EXIF stripping", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireStaffOrAdmin.mockResolvedValue({
      user: { id: "staff-1", email: "s@tradiepro.local", role: "STAFF", name: "Tradie" },
    });
    mockCanAccessJob.mockResolvedValue(true);
    mockPrisma.$transaction.mockImplementation(async (fn) => fn(mockPrisma));
    mockPrisma.job.findUnique.mockResolvedValue({
      id: "job-1",
      jobNumber: "JOB-01001",
      status: "IN_PROGRESS",
      startedAt: new Date(Date.now() - 3600_000),
      completedAt: null,
      deletedAt: null,
      bookingId: null,
      leadId: null,
      client: { id: "cli-1", email: "c@example.com", phone: null, fbclid: null, gclid: null },
      lead: null,
      assignments: [{ staffId: "staff-1" }],
    });
  });

  it("blocks completion when BEFORE or AFTER photos are missing", async () => {
    // Case 1: 0 before, 0 after
    mockPrisma.jobPhoto.count.mockResolvedValueOnce(0).mockResolvedValueOnce(0);
    await expect(
      transitionJobStatus({
        jobId: "job-1",
        toStatus: "COMPLETED",
        actorUserId: "staff-1",
      })
    ).rejects.toThrow(JobPhotoGateError);

    // Case 2: 1 before, 0 after -> HTTP 422 from /api/jobs/[id]/finish
    mockPrisma.jobPhoto.count.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    const res = await finishJobRoute(new Request("http://localhost/api/jobs/job-1/finish", { method: "POST" }), {
      params: Promise.resolve({ id: "job-1" }),
    });
    expect(res.status).toBe(422);
    const json = (await res.json()) as { error: string };
    expect(json.error).toContain("AFTER photo");
  });

  it("completes job and auto-builds timesheet when >=1 BEFORE and >=1 AFTER photo exist", async () => {
    mockPrisma.jobPhoto.count.mockResolvedValueOnce(1).mockResolvedValueOnce(1);
    mockPrisma.job.update.mockResolvedValue({
      id: "job-1",
      jobNumber: "JOB-01001",
      status: "COMPLETED",
      completedAt: new Date(),
    });
    mockPrisma.timesheet.create.mockResolvedValue({
      id: "ts-1",
      totalMinutes: 60,
    });

    const res = await finishJobRoute(
      new Request("http://localhost/api/jobs/job-1/finish", { method: "POST" }),
      { params: Promise.resolve({ id: "job-1" }) }
    );
    expect(res.status).toBe(200);
    expect(mockPrisma.job.update).toHaveBeenCalled();
    expect(mockPrisma.timesheet.create).toHaveBeenCalled();
  });

  it("strips EXIF/GPS metadata from uploaded photos on the server", async () => {
    const withExif = await sharp({
      create: { width: 20, height: 20, channels: 3, background: { r: 255, g: 0, b: 0 } },
    })
      .jpeg()
      .withExif({
        IFD0: { Make: "Apple", Model: "iPhone 15" },
        IFD2: { GPSLatitudeRef: "S", GPSLongitudeRef: "E" },
      })
      .toBuffer();

    const metaBefore = await sharp(withExif).metadata();
    expect(metaBefore.exif).toBeDefined();

    const cleaned = await stripExifAndNormalizeImage(withExif, "image/jpeg");
    const metaAfter = await sharp(cleaned.buffer).metadata();
    expect(metaAfter.exif).toBeUndefined();
  });
});
