import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";

export async function GET() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const items = await prisma.timesheet.findMany({
    include: {
      staff: { select: { id: true, name: true } },
      job: { select: { id: true, jobNumber: true, title: true } },
      approvedBy: { select: { id: true, name: true } },
    },
    orderBy: { startTime: "desc" },
    take: 200,
  });

  return NextResponse.json({ items });
}
