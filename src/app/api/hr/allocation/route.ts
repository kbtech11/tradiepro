import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { checkStaffAvailability } from "@/lib/booking-service";
import { formatZodError } from "@/lib/utils";

export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const url = new URL(req.url);
  const from = url.searchParams.get("from")
    ? new Date(url.searchParams.get("from")!)
    : new Date(Date.now() - 24 * 60 * 60 * 1000);
  const to = url.searchParams.get("to")
    ? new Date(url.searchParams.get("to")!)
    : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const [staff, jobs, bookings, leaves] = await Promise.all([
    prisma.user.findMany({
      where: { isActive: true, deletedAt: null, role: { in: ["ADMIN", "STAFF"] } },
      select: {
        id: true,
        name: true,
        staffProfile: { select: { roleTitle: true, staffType: true } },
      },
      orderBy: { name: "asc" },
    }),
    prisma.job.findMany({
      where: {
        deletedAt: null,
        status: { notIn: ["CANCELLED"] },
        scheduledStart: { gte: from, lte: to },
      },
      include: {
        assignments: { select: { staffId: true } },
        client: { select: { name: true } },
      },
      orderBy: { scheduledStart: "asc" },
    }),
    prisma.booking.findMany({
      where: {
        deletedAt: null,
        status: { in: ["CONFIRMED", "RESCHEDULED"] },
        startTime: { gte: from, lte: to },
      },
      orderBy: { startTime: "asc" },
    }),
    prisma.leaveRequest.findMany({
      where: {
        status: "APPROVED",
        startDate: { lte: to },
        endDate: { gte: from },
      },
    }),
  ]);

  return NextResponse.json({ staff, jobs, bookings, leaves });
}

const assignSchema = z.object({
  jobId: z.string().min(1),
  staffId: z.string().min(1),
});

export async function POST(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json();
  const parsed = assignSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const job = await prisma.job.findUnique({ where: { id: parsed.data.jobId } });
  if (!job || job.deletedAt) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  if (job.scheduledStart && job.scheduledEnd) {
    const avail = await checkStaffAvailability({
      staffId: parsed.data.staffId,
      startTime: job.scheduledStart,
      endTime: job.scheduledEnd,
      excludeBookingId: job.bookingId ?? undefined,
    });
    if (!avail.available) {
      return NextResponse.json({ error: avail.reason }, { status: 409 });
    }
    // Also check overlapping assigned jobs
    const overlapJob = await prisma.job.findFirst({
      where: {
        id: { not: job.id },
        deletedAt: null,
        status: { notIn: ["CANCELLED", "COMPLETED", "INVOICED", "PAID"] },
        assignments: { some: { staffId: parsed.data.staffId } },
        scheduledStart: { lt: job.scheduledEnd },
        scheduledEnd: { gt: job.scheduledStart },
      },
      select: { jobNumber: true },
    });
    if (overlapJob) {
      return NextResponse.json(
        { error: `Staff already assigned to overlapping job ${overlapJob.jobNumber}` },
        { status: 409 }
      );
    }
  }

  const assignment = await prisma.jobAssignment.upsert({
    where: {
      jobId_staffId: { jobId: job.id, staffId: parsed.data.staffId },
    },
    update: {},
    create: {
      jobId: job.id,
      staffId: parsed.data.staffId,
      assignedById: auth.user.id,
    },
  });

  return NextResponse.json({ item: assignment }, { status: 201 });
}
