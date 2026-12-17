import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireStaffOrAdmin, verifyCsrfRequest } from "@/lib/auth";
import { notifyAdmins } from "@/lib/notifications";
import { formatZodError } from "@/lib/utils";

const schema = z.object({
  leaveType: z.string().min(1, "Leave type is required"),
  startDate: z.string().min(1, "Start date is required"),
  endDate: z.string().min(1, "End date is required"),
  reason: z.string().optional().nullable(),
});

export async function GET() {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const items = await prisma.leaveRequest.findMany({
    where: { staffId: auth.user.id },
    orderBy: { createdAt: "desc" },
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
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const startDate = new Date(parsed.data.startDate);
  const endDate = new Date(parsed.data.endDate);
  if (endDate < startDate) {
    return NextResponse.json(
      { error: "End date must be on or after start date" },
      { status: 400 }
    );
  }

  const created = await prisma.leaveRequest.create({
    data: {
      staffId: auth.user.id,
      leaveType: parsed.data.leaveType,
      startDate,
      endDate,
      reason: parsed.data.reason || null,
      status: "PENDING",
    },
  });

  await notifyAdmins({
    type: "LEAVE_REQUESTED",
    title: `Leave Request: ${auth.user.name}`,
    message: `${parsed.data.leaveType} from ${parsed.data.startDate} to ${parsed.data.endDate}`,
    linkUrl: "/hr",
  }).catch(() => undefined);

  return NextResponse.json({ item: created }, { status: 201 });
}
