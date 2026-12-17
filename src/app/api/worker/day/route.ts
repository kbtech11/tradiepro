import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaffOrAdmin } from "@/lib/auth";

export async function GET() {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const userId = auth.user.id;
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date();
  endOfDay.setHours(23, 59, 59, 999);

  const [myJobs, myFollowUps, myPayItems, upcomingBookings] = await Promise.all([
    prisma.job.findMany({
      where: {
        deletedAt: null,
        assignments: { some: { staffId: userId } },
        status: { in: ["SCHEDULED", "IN_PROGRESS", "ON_HOLD", "COMPLETED"] },
      },
      include: {
        client: { select: { id: true, name: true, phone: true, email: true } },
        serviceType: { select: { name: true } },
        photos: {
          where: { deletedAt: null },
          select: { id: true, photoType: true },
        },
      },
      orderBy: [{ scheduledStart: "asc" }, { createdAt: "desc" }],
      take: 30,
    }),
    prisma.lead.findMany({
      where: {
        deletedAt: null,
        assignedStaffId: userId,
        status: { in: ["NEW", "CONTACTED", "FOLLOW_UP", "QUOTE_SENT", "POSTPONED"] },
        nextFollowUpAt: { lte: new Date(Date.now() + 48 * 60 * 60 * 1000) },
      },
      orderBy: { nextFollowUpAt: "asc" },
      take: 15,
    }),
    prisma.payItem.findMany({
      where: { staffId: userId },
      include: { payRun: { select: { payRunNumber: true, periodStart: true, periodEnd: true } } },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
    prisma.booking.findMany({
      where: {
        deletedAt: null,
        assignedStaffId: userId,
        status: { in: ["CONFIRMED", "RESCHEDULED"] },
        startTime: { gte: startOfDay },
      },
      orderBy: { startTime: "asc" },
      take: 10,
    }),
  ]);

  const jobsMissingPhotos = myJobs.filter((j) => {
    const hasBefore = j.photos.some((p) => p.photoType === "BEFORE");
    const hasAfter = j.photos.some((p) => p.photoType === "AFTER");
    return !hasBefore || !hasAfter;
  });

  const jobsToday = myJobs.filter(
    (j) =>
      j.scheduledStart &&
      j.scheduledStart >= startOfDay &&
      j.scheduledStart <= endOfDay
  );

  return NextResponse.json({
    jobsToday,
    myJobs,
    jobsMissingPhotos,
    myFollowUps,
    myPayItems,
    upcomingBookings,
  });
}
