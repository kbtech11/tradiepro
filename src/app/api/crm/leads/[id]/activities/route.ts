import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  canUserAccessLead,
  requireStaffOrAdmin,
  verifyCsrfRequest,
} from "@/lib/auth";
import { formatZodError } from "@/lib/utils";
import { LeadActivityType } from "@prisma/client";

const activitySchema = z.object({
  type: z.nativeEnum(LeadActivityType).default("NOTE"),
  title: z.string().min(1, "Title is required"),
  details: z.string().optional().nullable(),
  nextFollowUpAt: z.string().optional().nullable(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  if (!(await canUserAccessLead(auth.user, id))) {
    return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  }

  const body = await req.json();
  const parsed = activitySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const activity = await prisma.leadActivity.create({
    data: {
      leadId: id,
      userId: auth.user.id,
      type: parsed.data.type,
      title: parsed.data.title,
      details: parsed.data.details || null,
    },
  });

  if (parsed.data.nextFollowUpAt !== undefined) {
    await prisma.lead.update({
      where: { id },
      data: {
        nextFollowUpAt: parsed.data.nextFollowUpAt
          ? new Date(parsed.data.nextFollowUpAt)
          : null,
      },
    });
  }

  return NextResponse.json({ item: activity }, { status: 201 });
}
