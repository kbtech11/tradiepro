import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { processDueFollowUpRuns } from "@/lib/follow-up-runner";

export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const url = new URL(req.url);
  const status = url.searchParams.get("status")?.trim() || "";

  const items = await prisma.followUpRun.findMany({
    where: status ? { status: status as never } : {},
    include: {
      rule: { select: { id: true, name: true } },
      lead: { select: { id: true, name: true, email: true, phone: true, status: true } },
      quote: { select: { id: true, quoteNumber: true, status: true } },
    },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });

  return NextResponse.json({ items });
}

export async function POST() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const summary = await processDueFollowUpRuns();
  return NextResponse.json({ ok: true, summary });
}
