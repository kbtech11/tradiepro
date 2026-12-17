import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  canUserAccessLead,
  requireStaffOrAdmin,
  verifyCsrfRequest,
} from "@/lib/auth";
import { syncFollowUpForLeadStatus } from "@/lib/follow-up-triggers";
import { recordAuditLog } from "@/lib/audit";
import { formatZodError } from "@/lib/utils";
import { LeadStatus } from "@prisma/client";

const updateLeadSchema = z.object({
  name: z.string().min(1).optional(),
  phone: z.string().optional().nullable(),
  email: z.string().email().or(z.literal("")).optional().nullable(),
  address: z.string().optional().nullable(),
  serviceTypeId: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  status: z.nativeEnum(LeadStatus).optional(),
  assignedStaffId: z.string().optional().nullable(),
  tags: z.array(z.string()).optional(),
  nextFollowUpAt: z.string().optional().nullable(),
  lostReason: z.string().optional().nullable(),
  postponedReason: z.string().optional().nullable(),
  followUpPaused: z.boolean().optional(),
  estimatedValueCents: z.number().int().min(0).optional(),
  statusNote: z.string().optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  if (!(await canUserAccessLead(auth.user, id))) {
    return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  }

  const lead = await prisma.lead.findUnique({
    where: { id },
    include: {
      serviceType: true,
      assignedStaff: { select: { id: true, name: true, email: true } },
      client: true,
      activities: {
        orderBy: { createdAt: "desc" },
        include: { user: { select: { id: true, name: true } } },
      },
      bookings: {
        where: { deletedAt: null },
        orderBy: { startTime: "desc" },
      },
      quotes: {
        where: { deletedAt: null },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  return NextResponse.json({ item: lead });
}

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
  if (!(await canUserAccessLead(auth.user, id))) {
    return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  }

  const body = await req.json();
  const parsed = updateLeadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const existing = await prisma.lead.findUnique({ where: { id } });
  if (!existing || existing.deletedAt) {
    return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  }

  const { statusNote, nextFollowUpAt, assignedStaffId, email, ...rest } = parsed.data;
  const safeAssignedStaffId =
    auth.user.role === "ADMIN" ? assignedStaffId : undefined;

  const updated = await prisma.lead.update({
    where: { id },
    data: {
      ...rest,
      ...(email !== undefined ? { email: email ? email.toLowerCase().trim() : null } : {}),
      ...(safeAssignedStaffId !== undefined ? { assignedStaffId: safeAssignedStaffId } : {}),
      ...(nextFollowUpAt !== undefined
        ? { nextFollowUpAt: nextFollowUpAt ? new Date(nextFollowUpAt) : null }
        : {}),
    },
  });

  if (parsed.data.status && parsed.data.status !== existing.status) {
    await prisma.leadActivity.create({
      data: {
        leadId: id,
        userId: auth.user.id,
        type: "STATUS_CHANGE",
        title: `Status changed: ${existing.status} → ${parsed.data.status}`,
        details: statusNote || parsed.data.postponedReason || parsed.data.lostReason || null,
      },
    });
    await syncFollowUpForLeadStatus(id, parsed.data.status).catch(() => undefined);
    await recordAuditLog({
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      action: "LEAD_STATUS_CHANGED",
      entityType: "Lead",
      entityId: id,
      beforeData: { status: existing.status },
      afterData: { status: parsed.data.status },
    });
  } else if (statusNote) {
    await prisma.leadActivity.create({
      data: {
        leadId: id,
        userId: auth.user.id,
        type: "NOTE",
        title: "Note added",
        details: statusNote,
      },
    });
  }

  return NextResponse.json({ item: updated });
}

export async function DELETE(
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

  await prisma.lead.update({
    where: { id },
    data: { deletedAt: new Date() },
  });

  await recordAuditLog({
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    action: "LEAD_DELETED",
    entityType: "Lead",
    entityId: id,
  });

  return NextResponse.json({ ok: true });
}
