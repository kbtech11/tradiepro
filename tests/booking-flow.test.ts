import { beforeEach, describe, expect, it, vi } from "vitest";

interface MemBooking {
  id: string;
  bookingNumber: string;
  leadId: string | null;
  clientId: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string;
  serviceTypeId: string | null;
  description: string | null;
  startTime: Date;
  endTime: Date;
  durationMinutes: number;
  assignedStaffId: string;
  status: "CONFIRMED" | "RESCHEDULED" | "CANCELLED" | "COMPLETED";
  cancelReason: string | null;
  deletedAt: Date | null;
}

interface MemJob {
  id: string;
  jobNumber: string;
  bookingId: string | null;
  status: string;
  scheduledStart: Date | null;
  scheduledEnd: Date | null;
  estimatedDurationMinutes: number;
}

interface MemLead {
  id: string;
  status: string;
  email: string | null;
  clientId: string | null;
  source: string;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  utmTerm: string | null;
  gclid: string | null;
  fbclid: string | null;
}

const mem = {
  bookings: [] as MemBooking[],
  jobs: [] as MemJob[],
  leads: [] as MemLead[],
  leaves: [] as Array<{ id: string; staffId: string; leaveType: string; status: string; startDate: Date; endDate: Date }>,
  history: [] as Array<Record<string, unknown>>,
  seq: 1000,
};

const { mockDb } = vi.hoisted(() => {
  return { mockDb: {} as Record<string, unknown> };
});

function buildTx() {
  const models = {
    booking: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        const statuses = (where.status as { in?: string[] })?.in ?? [];
        const excludeId = (where.id as { not?: string })?.not;
        const ltEnd = (where.startTime as { lt: Date }).lt;
        const gtStart = (where.endTime as { gt: Date }).gt;
        return (
          mem.bookings.find(
            (b) =>
              b.assignedStaffId === where.assignedStaffId &&
              b.deletedAt === null &&
              statuses.includes(b.status) &&
              (!excludeId || b.id !== excludeId) &&
              b.startTime < ltEnd &&
              b.endTime > gtStart
          ) ?? null
        );
      },
      findUnique: async ({ where }: { where: { id: string } }) => {
        const b = mem.bookings.find((x) => x.id === where.id) ?? null;
        if (!b) return null;
        const job = mem.jobs.find((j) => j.bookingId === b.id) ?? null;
        return { ...b, job };
      },
      create: async ({ data }: { data: Omit<MemBooking, "id" | "cancelReason" | "deletedAt"> }) => {
        const created: MemBooking = {
          id: `bkg-${mem.bookings.length + 1}`,
          ...data,
          cancelReason: null,
          deletedAt: null,
        };
        mem.bookings.push(created);
        return created;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<MemBooking> }) => {
        const b = mem.bookings.find((x) => x.id === where.id)!;
        Object.assign(b, data);
        return b;
      },
    },
    leaveRequest: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        const lteEnd = (where.startDate as { lte: Date }).lte;
        const gteStart = (where.endDate as { gte: Date }).gte;
        return (
          mem.leaves.find(
            (l) =>
              l.staffId === where.staffId &&
              l.status === where.status &&
              l.startDate <= lteEnd &&
              l.endDate >= gteStart
          ) ?? null
        );
      },
    },
    client: {
      findFirst: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: `cli-${Date.now()}`,
        ...data,
      }),
    },
    lead: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        mem.leads.find((l) => l.id === where.id) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Partial<MemLead> }) => {
        const l = mem.leads.find((x) => x.id === where.id)!;
        Object.assign(l, data);
        return l;
      },
    },
    leadActivity: { create: async () => ({}) },
    bookingHistory: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        mem.history.push(data);
        return data;
      },
    },
    serviceType: { findUnique: async () => null },
    job: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const job: MemJob = {
          id: `job-${mem.jobs.length + 1}`,
          jobNumber: String(data.jobNumber),
          bookingId: String(data.bookingId),
          status: String(data.status),
          scheduledStart: (data.scheduledStart as Date) ?? null,
          scheduledEnd: (data.scheduledEnd as Date) ?? null,
          estimatedDurationMinutes: Number(data.estimatedDurationMinutes || 60),
        };
        mem.jobs.push(job);
        return job;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<MemJob> }) => {
        const j = mem.jobs.find((x) => x.id === where.id)!;
        Object.assign(j, data);
        return j;
      },
    },
    jobStatusHistory: { create: async () => ({}) },
    sequenceCounter: {
      upsert: async () => ({
        prefix: "SEQ-",
        currentValue: ++mem.seq,
        padding: 5,
      }),
    },
    auditLog: { create: async () => ({}) },
  };
  return {
    ...models,
    $transaction: async <T>(fn: (t: typeof models) => Promise<T>) => fn(models),
  };
}

Object.assign(mockDb, buildTx());

vi.mock("@/lib/prisma", () => ({
  prisma: mockDb,
}));

vi.mock("@/lib/follow-up-triggers", () => ({
  syncFollowUpForLeadStatus: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/integrations", () => ({
  sendTransactionalEmail: vi.fn().mockResolvedValue({ sent: false }),
  sendSmsMessage: vi.fn().mockResolvedValue({ sent: false }),
}));

vi.mock("@/lib/notifications", () => ({
  notifyUser: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/settings", () => ({
  getLocalizationSettings: vi.fn().mockResolvedValue({ timezone: "Australia/Sydney" }),
  getCompanyProfileSetting: vi.fn().mockResolvedValue({ companyName: "TradiePro" }),
}));

vi.mock("@/lib/conversion-events", () => ({
  dispatchConversionEvent: vi.fn().mockResolvedValue(undefined),
}));

import {
  BookingConflictError,
  cancelBookingWithJob,
  checkStaffAvailability,
  createBookingWithJob,
  rescheduleBookingWithJob,
} from "@/lib/booking-service";

describe("CRM booking flow: double-booking, reschedule, and cancel frees slot", () => {
  beforeEach(() => {
    mem.bookings = [];
    mem.jobs = [];
    mem.leaves = [];
    mem.history = [];
    mem.leads = [
      {
        id: "lead-1",
        status: "NEW",
        email: "jane@example.com",
        clientId: null,
        source: "WEBSITE",
        utmSource: null,
        utmMedium: null,
        utmCampaign: null,
        utmContent: null,
        utmTerm: null,
        gclid: null,
        fbclid: null,
      },
    ];
  });

  it("blocks double-booking for the same staff and overlapping slot", async () => {
    const start = new Date("2026-12-20T09:00:00.000Z");

    const first = await createBookingWithJob({
      leadId: "lead-1",
      name: "Jane Doe",
      email: "jane@example.com",
      phone: "0400000001",
      address: "10 George St",
      startTime: start,
      durationMinutes: 60,
      assignedStaffId: "staff-1",
      actorUserId: "staff-1",
    });

    expect(first.booking.status).toBe("CONFIRMED");
    expect(first.job.status).toBe("SCHEDULED");
    expect(mem.leads[0].status).toBe("BOOKED");

    // Overlapping 09:30 - 10:30 for same staff must throw BookingConflictError
    await expect(
      createBookingWithJob({
        name: "Bob Overlap",
        address: "20 George St",
        startTime: new Date("2026-12-20T09:30:00.000Z"),
        durationMinutes: 60,
        assignedStaffId: "staff-1",
        actorUserId: "admin-1",
      })
    ).rejects.toThrow(BookingConflictError);

    // Different staff at same time is allowed
    const otherStaff = await createBookingWithJob({
      name: "Bob Other Staff",
      address: "20 George St",
      startTime: start,
      durationMinutes: 60,
      assignedStaffId: "staff-2",
      actorUserId: "admin-1",
    });
    expect(otherStaff.booking.assignedStaffId).toBe("staff-2");
  });

  it("blocks booking when staff has approved leave", async () => {
    mem.leaves.push({
      id: "leave-1",
      staffId: "staff-1",
      leaveType: "Annual",
      status: "APPROVED",
      startDate: new Date("2026-12-21T00:00:00.000Z"),
      endDate: new Date("2026-12-21T23:59:59.000Z"),
    });

    const avail = await checkStaffAvailability({
      staffId: "staff-1",
      startTime: new Date("2026-12-21T10:00:00.000Z"),
      endTime: new Date("2026-12-21T11:00:00.000Z"),
    });
    expect(avail.available).toBe(false);
    expect(avail.reason).toContain("approved Annual leave");
  });

  it("reschedules a booking, updates linked job, and frees the old slot", async () => {
    const slot1 = new Date("2026-12-22T09:00:00.000Z");
    const slot2 = new Date("2026-12-22T13:00:00.000Z");

    const { booking, job } = await createBookingWithJob({
      leadId: "lead-1",
      name: "Jane Doe",
      address: "10 George St",
      startTime: slot1,
      durationMinutes: 60,
      assignedStaffId: "staff-1",
      actorUserId: "staff-1",
    });

    const rescheduled = await rescheduleBookingWithJob({
      bookingId: booking.id,
      newStartTime: slot2,
      reason: "Client requested afternoon",
      actorUserId: "staff-1",
    });

    expect(rescheduled.status).toBe("RESCHEDULED");
    expect(rescheduled.startTime.toISOString()).toBe(slot2.toISOString());
    expect(job.scheduledStart?.toISOString()).toBe(slot2.toISOString());

    // Old slot (09:00) is now free and can be booked by someone else
    const replacement = await createBookingWithJob({
      name: "New Client in Freed Slot",
      address: "99 Pitt St",
      startTime: slot1,
      durationMinutes: 60,
      assignedStaffId: "staff-1",
      actorUserId: "admin-1",
    });
    expect(replacement.booking.status).toBe("CONFIRMED");
  });

  it("cancelling a booking frees the slot immediately, cancels linked job, and returns lead", async () => {
    const slot = new Date("2026-12-23T10:00:00.000Z");

    const { booking, job } = await createBookingWithJob({
      leadId: "lead-1",
      name: "Jane Doe",
      address: "10 George St",
      startTime: slot,
      durationMinutes: 60,
      assignedStaffId: "staff-1",
      actorUserId: "staff-1",
    });

    const cancelled = await cancelBookingWithJob({
      bookingId: booking.id,
      reason: "Client said not now",
      leadReturnStatus: "FOLLOW_UP",
      actorUserId: "staff-1",
    });

    expect(cancelled.status).toBe("CANCELLED");
    expect(job.status).toBe("CANCELLED");
    expect(mem.leads[0].status).toBe("FOLLOW_UP");

    // Slot is immediately freed!
    const avail = await checkStaffAvailability({
      staffId: "staff-1",
      startTime: slot,
      endTime: new Date("2026-12-23T11:00:00.000Z"),
    });
    expect(avail.available).toBe(true);

    const rebooked = await createBookingWithJob({
      name: "Rebooked Client",
      address: "50 King St",
      startTime: slot,
      durationMinutes: 60,
      assignedStaffId: "staff-1",
      actorUserId: "staff-1",
    });
    expect(rebooked.booking.status).toBe("CONFIRMED");
  });
});
