import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { canUserAccessLead, requireStaffOrAdmin, verifyCsrfRequest } from "@/lib/auth";
import { formatZodError } from "@/lib/utils";

const schema = z.object({
  action: z.enum(["PAUSE", "RESUME", "STOP"]),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const run = await prisma.followUpRun.findUnique({ where: { id } });
  if (!run) {
    return NextResponse.json({ error: "Follow-up run not found" }, { status: 404 });
  }
  if (auth.user.role === "STAFF") {
    if (!run.leadId || !(await canUserAccessLead(auth.user, run.leadId))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  const body = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  if (parsed.data.action === "PAUSE") {
    const updated = await prisma.followUpRun.update({
      where: { id },
      data: { status: "PAUSED", stopReason: `Paused by ${auth.user.name}` },
    });
    return NextResponse.json({ item: updated });
  }

  if (parsed.data.action === "RESUME") {
    const updated = await prisma.followUpRun.update({
      where: { id },
      data: {
        status: "ACTIVE",
        stopReason: null,
        nextRunAt: new Date(Date.now() + 60 * 1000),
      },
    });
    return NextResponse.json({ item: updated });
  }

  const updated = await prisma.followUpRun.update({
    where: { id },
    data: {
      status: "STOPPED_LOST",
      stopReason: `Stopped manually by ${auth.user.name}`,
      nextRunAt: null,
    },
  });
  return NextResponse.json({ item: updated });
}
