import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireStaffOrAdmin, verifyCsrfRequest } from "@/lib/auth";
import { formatZodError } from "@/lib/utils";

const manualSchema = z.object({
  jobId: z.string().optional().nullable(),
  startTime: z.string().datetime(),
  endTime: z.string().datetime(),
  breakMinutes: z.number().int().min(0).max(480).default(0),
  manualReason: z.string().min(3, "Reason is required for manual timesheet entry"),
  notes: z.string().optional().nullable(),
});

export async function GET() {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const items = await prisma.timesheet.findMany({
    where: { staffId: auth.user.id },
    include: { job: { select: { id: true, jobNumber: true, title: true } } },
    orderBy: { startTime: "desc" },
  });

  return NextResponse.json({ items });
}

export async function POST(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json();
  const parsed = manualSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const start = new Date(parsed.data.startTime);
  const end = new Date(parsed.data.endTime);
  if (end <= start) {
    return NextResponse.json(
      { error: "Finish time must be after start time" },
      { status: 400 }
    );
  }

  const totalMinutes = Math.max(
    1,
    Math.round((end.getTime() - start.getTime()) / 60000) -
      parsed.data.breakMinutes
  );

  const created = await prisma.timesheet.create({
    data: {
      staffId: auth.user.id,
      jobId: parsed.data.jobId || null,
      startTime: start,
      endTime: end,
      breakMinutes: parsed.data.breakMinutes,
      totalMinutes,
      isManual: true,
      manualReason: parsed.data.manualReason,
      notes: parsed.data.notes || null,
      status: "PENDING",
    },
  });

  return NextResponse.json({ item: created }, { status: 201 });
}
