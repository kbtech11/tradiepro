import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { nextSequenceNumber } from "@/lib/sequences";
import { recordAuditLog } from "@/lib/audit";
import { formatZodError } from "@/lib/utils";

const createPayRunSchema = z.object({
  periodStart: z.string().min(1),
  periodEnd: z.string().min(1),
  notes: z.string().optional().nullable(),
});

export async function GET() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const items = await prisma.payRun.findMany({
    include: {
      items: {
        include: {
          staff: {
            select: {
              id: true,
              name: true,
              email: true,
              staffProfile: { select: { staffType: true, payBasis: true, rateCents: true } },
            },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({ items });
}

export async function POST(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json();
  const parsed = createPayRunSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const periodStart = new Date(parsed.data.periodStart);
  const periodEnd = new Date(parsed.data.periodEnd);

  const staffUsers = await prisma.user.findMany({
    where: { deletedAt: null, role: { in: ["ADMIN", "STAFF"] }, isActive: true },
    include: { staffProfile: true },
  });

  const payRun = await prisma.$transaction(async (tx) => {
    const payRunNumber = await nextSequenceNumber("PAYRUN", tx);
    let totalPayRunCents = 0;
    const itemCreates = [];

    for (const member of staffUsers) {
      const profile = member.staffProfile;
      const rateCents = profile?.rateCents ?? 0;
      const payBasis = profile?.payBasis ?? "HOURLY";

      const [timesheets, completedJobs] = await Promise.all([
        tx.timesheet.findMany({
          where: {
            staffId: member.id,
            status: "APPROVED",
            startTime: { gte: periodStart, lte: periodEnd },
          },
        }),
        tx.job.count({
          where: {
            deletedAt: null,
            status: { in: ["COMPLETED", "INVOICED", "PAID"] },
            completedAt: { gte: periodStart, lte: periodEnd },
            assignments: { some: { staffId: member.id } },
          },
        }),
      ]);

      const totalMinutes = timesheets.reduce((sum, t) => sum + t.totalMinutes, 0);
      const hoursWorked = totalMinutes / 60;
      const uniqueDays = new Set(
        timesheets.map((t) => t.startTime.toISOString().slice(0, 10))
      ).size;

      let baseCents = 0;
      if (payBasis === "HOURLY") {
        baseCents = Math.round(hoursWorked * rateCents);
      } else if (payBasis === "DAILY") {
        baseCents = uniqueDays * rateCents;
      } else if (payBasis === "FIXED_JOB") {
        baseCents = completedJobs * rateCents;
      }

      if (baseCents > 0 || hoursWorked > 0 || completedJobs > 0) {
        totalPayRunCents += baseCents;
        itemCreates.push({
          staffId: member.id,
          baseCents,
          totalCents: baseCents,
          hoursWorked,
          jobsCompleted: completedJobs,
          status: "PENDING" as const,
        });
      }
    }

    const created = await tx.payRun.create({
      data: {
        payRunNumber,
        periodStart,
        periodEnd,
        status: "PENDING",
        totalCents: totalPayRunCents,
        notes: parsed.data.notes || null,
        createdById: auth.user.id,
        items: { create: itemCreates },
      },
      include: { items: true },
    });

    await recordAuditLog(
      {
        actorUserId: auth.user.id,
        actorEmail: auth.user.email,
        action: "PAYRUN_CREATED",
        entityType: "PayRun",
        entityId: created.id,
        afterData: { payRunNumber, totalCents: totalPayRunCents },
      },
      tx
    );

    return created;
  });

  return NextResponse.json({ item: payRun }, { status: 201 });
}
