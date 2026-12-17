import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { formatZodError } from "@/lib/utils";

const schema = z.object({
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
  startTime: z.string().datetime().optional(),
  endTime: z.string().datetime().optional(),
  breakMinutes: z.number().int().min(0).optional(),
  notes: z.string().optional().nullable(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const existing = await prisma.timesheet.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Timesheet not found" }, { status: 404 });
  }

  const body = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const start = parsed.data.startTime ? new Date(parsed.data.startTime) : existing.startTime;
  const end = parsed.data.endTime ? new Date(parsed.data.endTime) : existing.endTime;
  const brk = parsed.data.breakMinutes ?? existing.breakMinutes;
  const totalMinutes = Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000) - brk);

  const updated = await prisma.timesheet.update({
    where: { id },
    data: {
      startTime: start,
      endTime: end,
      breakMinutes: brk,
      totalMinutes,
      ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes } : {}),
      ...(parsed.data.status
        ? {
            status: parsed.data.status,
            approvedById: parsed.data.status === "APPROVED" ? auth.user.id : null,
            approvedAt: parsed.data.status === "APPROVED" ? new Date() : null,
          }
        : {}),
    },
  });

  return NextResponse.json({ item: updated });
}
