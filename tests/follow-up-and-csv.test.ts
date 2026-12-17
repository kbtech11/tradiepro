import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: {
    lead: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    leadActivity: { create: vi.fn() },
    followUpRule: { findMany: vi.fn() },
    followUpRun: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    suppression: { findUnique: vi.fn() },
    contact: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    emailEvent: { create: vi.fn() },
    setting: { findUnique: vi.fn() },
  },
}));

vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/integrations", () => ({
  sendTransactionalEmail: vi.fn().mockResolvedValue({ sent: true, messageId: "msg-1" }),
  sendSmsMessage: vi.fn().mockResolvedValue({ sent: false }),
}));
vi.mock("@/lib/notifications", () => ({
  notifyUser: vi.fn().mockResolvedValue(undefined),
  notifyAdmins: vi.fn().mockResolvedValue(undefined),
}));

import {
  stopFollowUpsOnReplyOrUnsubscribe,
  syncFollowUpForLeadStatus,
} from "@/lib/follow-up-triggers";
import { isWithinQuietHours, processDueFollowUpRuns } from "@/lib/follow-up-runner";
import { parseAndValidateLeadCsv } from "@/lib/csv-import";
import { validateMappedContactRows } from "@/lib/marketing-import";

describe("Follow-up engine stop conditions, quiet hours, and Nurture tagging", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.setting.findUnique.mockResolvedValue(null);
  });

  it("stops active follow-ups and records recovered revenue when lead becomes BOOKED", async () => {
    mockPrisma.lead.findUnique.mockResolvedValue({ estimatedValueCents: 85000 });
    mockPrisma.followUpRun.findMany.mockResolvedValue([
      { id: "run-1", attemptsCount: 2 },
    ]);

    await syncFollowUpForLeadStatus("lead-1", "BOOKED");

    expect(mockPrisma.followUpRun.update).toHaveBeenCalledWith({
      where: { id: "run-1" },
      data: expect.objectContaining({
        status: "STOPPED_BOOKED",
        nextRunAt: null,
        recoveredRevenueCents: 85000,
      }),
    });
  });

  it("stops active follow-ups when lead is marked LOST, REPLIED, or UNSUBSCRIBED", async () => {
    await syncFollowUpForLeadStatus("lead-1", "LOST");
    expect(mockPrisma.followUpRun.updateMany).toHaveBeenCalledWith({
      where: { leadId: "lead-1", status: { in: ["ACTIVE", "PAUSED"] } },
      data: expect.objectContaining({ status: "STOPPED_LOST", nextRunAt: null }),
    });

    await stopFollowUpsOnReplyOrUnsubscribe({
      leadId: "lead-2",
      reason: "REPLIED",
    });
    expect(mockPrisma.followUpRun.updateMany).toHaveBeenCalledWith({
      where: { leadId: "lead-2", status: { in: ["ACTIVE", "PAUSED"] } },
      data: expect.objectContaining({ status: "STOPPED_REPLIED", nextRunAt: null }),
    });

    mockPrisma.lead.findMany.mockResolvedValue([{ id: "lead-3" }]);
    await stopFollowUpsOnReplyOrUnsubscribe({
      email: "unsub@example.com",
      reason: "UNSUBSCRIBED",
    });
    expect(mockPrisma.followUpRun.updateMany).toHaveBeenCalledWith({
      where: { leadId: { in: ["lead-3"] }, status: { in: ["ACTIVE", "PAUSED"] } },
      data: expect.objectContaining({ status: "STOPPED_UNSUBSCRIBED", nextRunAt: null }),
    });
  });

  it("does not enroll suppressed leads into follow-up runs", async () => {
    mockPrisma.lead.findUnique.mockResolvedValue({
      id: "lead-sup",
      email: "blocked@example.com",
      followUpPaused: false,
      deletedAt: null,
    });
    mockPrisma.suppression.findUnique.mockResolvedValue({ id: "sup-1" });

    await syncFollowUpForLeadStatus("lead-sup", "NEW");
    expect(mockPrisma.followUpRun.create).not.toHaveBeenCalled();
  });

  it("correctly evaluates overnight quiet hours and tags Nurture when sequence finishes unbooked", async () => {
    // 21:30 UTC is inside 20:00-08:00 UTC quiet hours; 10:30 UTC is outside
    expect(
      isWithinQuietHours(new Date("2026-12-17T21:30:00Z"), "20:00", "08:00", "UTC")
    ).toBe(true);
    expect(
      isWithinQuietHours(new Date("2026-12-17T10:30:00Z"), "20:00", "08:00", "UTC")
    ).toBe(false);

    // Run final step -> marks COMPLETED_NURTURE and tags Lead + Contact "Nurture"
    mockPrisma.followUpRun.findMany.mockResolvedValue([
      {
        id: "run-last",
        ruleId: "rule-1",
        leadId: "lead-9",
        quoteId: null,
        currentStepOrder: 1,
        attemptsCount: 0,
        status: "ACTIVE",
        rule: {
          id: "rule-1",
          isActive: true,
          quietHoursStart: "00:00",
          quietHoursEnd: "00:00",
          maxAttempts: 1,
          stopOnBooked: true,
          stopOnLost: true,
          steps: [
            {
              stepOrder: 1,
              channel: "EMAIL",
              delayHours: 1,
              subject: "Hi {{lead.name}}",
              bodyTemplate: "<p>Checking in</p>",
            },
          ],
        },
        lead: {
          id: "lead-9",
          name: "Alex Nurture",
          email: "alex@example.com",
          phone: "0411111111",
          address: "1 Main St",
          status: "POSTPONED",
          followUpPaused: false,
          deletedAt: null,
          estimatedValueCents: 0,
          serviceType: { name: "Plumbing" },
          assignedStaffId: null,
        },
        quote: null,
      },
    ]);
    mockPrisma.suppression.findUnique.mockResolvedValue(null);
    mockPrisma.contact.findUnique.mockResolvedValue({ id: "c-9", tags: [] });
    mockPrisma.lead.findUnique.mockResolvedValue({
      id: "lead-9",
      name: "Alex Nurture",
      phone: "0411111111",
      source: "META",
      tags: [],
    });

    const summary = await processDueFollowUpRuns();
    expect(summary.completedNurture).toBe(1);
    expect(mockPrisma.followUpRun.update).toHaveBeenCalledWith({
      where: { id: "run-last" },
      data: expect.objectContaining({ status: "COMPLETED_NURTURE", nextRunAt: null }),
    });
    expect(mockPrisma.lead.update).toHaveBeenCalledWith({
      where: { id: "lead-9" },
      data: { tags: ["Nurture"] },
    });
    expect(mockPrisma.contact.update).toHaveBeenCalledWith({
      where: { id: "c-9" },
      data: { tags: ["Nurture"] },
    });
  });
});

describe("CSV import validation & mapping", () => {
  it("validates CRM lead CSV with custom mapping and reports row errors", () => {
    const csv = [
      "Full Name,Email Address,Mobile,Street",
      "Sam Smith,sam@example.com,0400111222,12 Oak Rd",
      ",missingname@example.com,0400111333,14 Oak Rd",
      "Bad Email,not-an-email,0400111444,16 Oak Rd",
    ].join("\n");

    const res = parseAndValidateLeadCsv(csv, {
      name: "Full Name",
      email: "Email Address",
      phone: "Mobile",
      address: "Street",
    });

    expect(res.validRows).toHaveLength(1);
    expect(res.validRows[0]).toMatchObject({
      rowNumber: 2,
      name: "Sam Smith",
      email: "sam@example.com",
    });
    expect(res.errors).toHaveLength(2);
    expect(res.errors[0].rowNumber).toBe(3);
    expect(res.errors[1].rowNumber).toBe(4);
  });

  it("validates Marketing contact CSV rows, tags, and custom fields", () => {
    const res = validateMappedContactRows(
      [
        { Email: "VIP@Example.com", FName: "Kate", Tags: "vip, winter-promo", Suburb: "Bondi" },
        { Email: "bad", FName: "Invalid", Tags: "", Suburb: "" },
      ],
      ["Email", "FName", "Tags", "Suburb"],
      { email: "Email", firstName: "FName", tags: "Tags" }
    );

    expect(res.validRows).toHaveLength(1);
    expect(res.validRows[0].email).toBe("vip@example.com");
    expect(res.validRows[0].tags).toEqual(["vip", "winter-promo"]);
    expect(res.validRows[0].customFields).toEqual({ Suburb: "Bondi" });
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0].rowNumber).toBe(3);
  });
});
