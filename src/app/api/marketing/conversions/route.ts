import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { dispatchConversionEvent } from "@/lib/conversion-events";

export async function GET() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const items = await prisma.conversionEvent.findMany({
    include: {
      lead: { select: { id: true, name: true } },
      booking: { select: { id: true, bookingNumber: true } },
      job: { select: { id: true, jobNumber: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 150,
  });

  return NextResponse.json({ items });
}

export async function POST(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const failed = await prisma.conversionEvent.findMany({
    where: { status: "FAILED", attempts: { lt: 5 } },
    include: {
      lead: true,
      job: { include: { client: true } },
    },
    take: 25,
  });

  for (const ev of failed) {
    await dispatchConversionEvent({
      eventName:
        ev.eventName === "Purchase"
          ? "Purchase"
          : ev.eventName === "Schedule"
          ? "Schedule"
          : "Lead",
      leadId: ev.leadId,
      bookingId: ev.bookingId,
      jobId: ev.jobId,
      email: ev.lead?.email ?? ev.job?.client?.email,
      phone: ev.lead?.phone ?? ev.job?.client?.phone,
      valueCents: ev.valueCents,
      currency: ev.currency,
      fbclid: ev.lead?.fbclid,
      gclid: ev.lead?.gclid,
    }).catch(() => undefined);
  }

  return NextResponse.json({ ok: true, retried: failed.length });
}
