import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { notifyUser } from "@/lib/notifications";
import { formatZodError } from "@/lib/utils";

const schema = z.object({
  status: z.enum(["APPROVED", "REJECTED"]),
  reviewNote: z.string().optional().nullable(),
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
  const body = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const updated = await prisma.leaveRequest.update({
    where: { id },
    data: {
      status: parsed.data.status,
      reviewNote: parsed.data.reviewNote || null,
      reviewedById: auth.user.id,
      reviewedAt: new Date(),
    },
  });

  await notifyUser({
    userId: updated.staffId,
    type: "LEAVE_REVIEWED",
    title: `Leave Request ${parsed.data.status}`,
    message: `Your ${updated.leaveType} leave request was ${parsed.data.status.toLowerCase()}.`,
    linkUrl: "/worker/hr",
  }).catch(() => undefined);

  return NextResponse.json({ item: updated });
}
