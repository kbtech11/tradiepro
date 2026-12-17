import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaffOrAdmin, buildJobScopeWhere, buildLeadScopeWhere, buildBookingScopeWhere } from "@/lib/auth";

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export async function GET(req: Request) {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const now = new Date();
  const url = new URL(req.url);
  const requestedFrom = url.searchParams.get("from");
  const requestedTo = url.searchParams.get("to");
  const from = requestedFrom && !Number.isNaN(Date.parse(requestedFrom))
    ? new Date(requestedFrom)
    : new Date(now.getFullYear(), now.getMonth(), 1);
  const to = requestedTo && !Number.isNaN(Date.parse(requestedTo))
    ? new Date(requestedTo)
    : now;
  if (from > to) {
    return NextResponse.json({ error: "The start date must be before the end date." }, { status: 400 });
  }

  const today = startOfDay(now);
  const tomorrow = new Date(today.getTime() + 86400000);
  const weekEnd = new Date(today.getTime() + 7 * 86400000);

  if (auth.user.role === "STAFF") {
    const jobWhere = { ...buildJobScopeWhere(auth.user) };
    const leadWhere = { ...buildLeadScopeWhere(auth.user) };
    const bookingWhere = { ...buildBookingScopeWhere(auth.user) };
    const [myJobsToday, upcomingBookings, leads, followUps, missingPhotos, recentPayItems] = await Promise.all([
      prisma.job.findMany({
        where: { ...jobWhere, scheduledStart: { gte: today, lt: tomorrow }, status: { in: ["SCHEDULED", "IN_PROGRESS"] } },
        include: { client: { select: { name: true, phone: true } }, assignments: { include: { staff: { select: { name: true } } } } },
        orderBy: { scheduledStart: "asc" }, take: 8,
      }),
      prisma.booking.findMany({ where: { ...bookingWhere, startTime: { gte: now }, status: { in: ["CONFIRMED", "RESCHEDULED"] } }, orderBy: { startTime: "asc" }, take: 8 }),
      prisma.lead.count({ where: { ...leadWhere, status: { notIn: ["WON", "LOST"] } } }),
      prisma.followUpRun.count({ where: { status: "ACTIVE", nextRunAt: { lte: now }, lead: { is: { ...leadWhere } } } }),
      prisma.job.findMany({
        where: { ...jobWhere, status: { in: ["SCHEDULED", "IN_PROGRESS"] }, NOT: { photos: { some: { photoType: "BEFORE", deletedAt: null } } } },
        select: { id: true, jobNumber: true, title: true }, take: 8,
      }),
      prisma.payItem.findMany({ where: { staffId: auth.user.id }, include: { payRun: { select: { periodStart: true, periodEnd: true, status: true } } }, orderBy: { createdAt: "desc" }, take: 5 }),
    ]);
    return NextResponse.json({ role: "STAFF", myJobsToday, upcomingBookings, activeLeads: leads, followUpsDue: followUps, missingPhotos, recentPayItems });
  }

  const [paid, outstandingInvoices, overdueInvoices, jobsByStatus, newLeads, bookingsToday, bookingsWeek, followUpsDue, inProgressJobs, recentActivity, leadsBySource] = await Promise.all([
    prisma.payment.aggregate({ where: { status: "SUCCEEDED", paidAt: { gte: from, lte: to } }, _sum: { amountCents: true } }),
    prisma.invoice.findMany({ where: { deletedAt: null, status: { in: ["SENT", "VIEWED", "PARTIALLY_PAID", "OVERDUE"] } }, select: { totalCents: true, amountPaidCents: true } }),
    prisma.invoice.findMany({ where: { deletedAt: null, dueDate: { lt: today }, status: { notIn: ["PAID", "VOID", "DRAFT"] } }, select: { totalCents: true, amountPaidCents: true } }),
    prisma.job.groupBy({ by: ["status"], where: { deletedAt: null }, _count: { _all: true } }),
    prisma.lead.count({ where: { deletedAt: null, createdAt: { gte: from, lte: to } } }),
    prisma.booking.count({ where: { deletedAt: null, status: { in: ["CONFIRMED", "RESCHEDULED"] }, startTime: { gte: today, lt: tomorrow } } }),
    prisma.booking.count({ where: { deletedAt: null, status: { in: ["CONFIRMED", "RESCHEDULED"] }, startTime: { gte: today, lt: weekEnd } } }),
    prisma.followUpRun.count({ where: { status: "ACTIVE", nextRunAt: { lte: now } } }),
    prisma.job.findMany({ where: { deletedAt: null, status: "IN_PROGRESS" }, select: { id: true, assignments: { select: { staffId: true, staff: { select: { name: true } } } } } }),
    prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 8, include: { actor: { select: { name: true, email: true } } } }),
    prisma.lead.groupBy({ by: ["source"], where: { deletedAt: null, createdAt: { gte: from, lte: to } }, _count: { _all: true } }),
  ]);

  const outstandingCents = outstandingInvoices.reduce((sum, invoice) => sum + Math.max(0, invoice.totalCents - invoice.amountPaidCents), 0);
  const overdueCents = overdueInvoices.reduce((sum, invoice) => sum + Math.max(0, invoice.totalCents - invoice.amountPaidCents), 0);
  const activeStaff = new Map<string, string>();
  for (const job of inProgressJobs) for (const assignment of job.assignments) activeStaff.set(assignment.staffId, assignment.staff.name);

  return NextResponse.json({
    role: "ADMIN",
    revenueCents: paid._sum.amountCents ?? 0,
    outstandingCents,
    overdueCents,
    jobsByStatus: jobsByStatus.map((item) => ({ status: item.status, count: item._count._all })),
    newLeads,
    bookingsToday,
    bookingsWeek,
    followUpsDue,
    activeStaff: [...activeStaff].map(([id, name]) => ({ id, name })),
    recentActivity: recentActivity.map((item) => ({ id: item.id, action: item.action, entityType: item.entityType, createdAt: item.createdAt, actorName: item.actor?.name ?? item.actorEmail ?? "System" })),
    leadsBySource: leadsBySource.map((item) => ({ source: item.source, count: item._count._all })),
    dateRange: { from: from.toISOString(), to: to.toISOString() },
  });
}