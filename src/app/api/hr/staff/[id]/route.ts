import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { generateRandomToken, sha256 } from "@/lib/crypto";
import { sendTransactionalEmail } from "@/lib/integrations";
import { recordAuditLog } from "@/lib/audit";
import { formatZodError } from "@/lib/utils";
import { PayBasis, StaffType } from "@prisma/client";

const updateSchema = z.object({
  name: z.string().min(1).optional(),
  phone: z.string().optional().nullable(),
  isActive: z.boolean().optional(),
  role: z.enum(["ADMIN", "STAFF"]).optional(),
  staffType: z.nativeEnum(StaffType).optional(),
  roleTitle: z.string().optional(),
  payBasis: z.nativeEnum(PayBasis).optional(),
  rateCents: z.number().int().min(0).optional(),
  startDate: z.string().optional().nullable(),
  abnOrTaxId: z.string().optional().nullable(),
  sendResetLink: z.boolean().optional(),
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
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const user = await prisma.user.findUnique({ where: { id } });
  if (!user || user.deletedAt) {
    return NextResponse.json({ error: "Staff member not found" }, { status: 404 });
  }

  if (parsed.data.sendResetLink) {
    const raw = generateRandomToken(32);
    await prisma.verificationToken.create({
      data: {
        tokenHash: sha256(raw),
        userId: user.id,
        email: user.email,
        type: "PASSWORD_RESET",
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });
    const appUrl = process.env.APP_URL || "http://localhost:3000";
    const resetUrl = `${appUrl}/set-password?token=${raw}`;
    await sendTransactionalEmail({
      to: user.email,
      subject: "TradiePro Access Reset",
      html: `<p>Hi ${user.name},</p><p>An administrator reset your access. Set a new password here:</p><p><a href="${resetUrl}">${resetUrl}</a></p>`,
    }).catch(() => undefined);

    return NextResponse.json({ ok: true, resetUrl });
  }

  const updated = await prisma.user.update({
    where: { id },
    data: {
      ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
      ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone } : {}),
      ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
      ...(parsed.data.role !== undefined ? { role: parsed.data.role } : {}),
      staffProfile: {
        upsert: {
          create: {
            staffType: parsed.data.staffType ?? "EMPLOYEE",
            roleTitle: parsed.data.roleTitle ?? "Technician",
            payBasis: parsed.data.payBasis ?? "HOURLY",
            rateCents: parsed.data.rateCents ?? 0,
          },
          update: {
            ...(parsed.data.staffType !== undefined ? { staffType: parsed.data.staffType } : {}),
            ...(parsed.data.roleTitle !== undefined ? { roleTitle: parsed.data.roleTitle } : {}),
            ...(parsed.data.payBasis !== undefined ? { payBasis: parsed.data.payBasis } : {}),
            ...(parsed.data.rateCents !== undefined ? { rateCents: parsed.data.rateCents } : {}),
            ...(parsed.data.startDate !== undefined
              ? { startDate: parsed.data.startDate ? new Date(parsed.data.startDate) : null }
              : {}),
            ...(parsed.data.abnOrTaxId !== undefined ? { abnOrTaxId: parsed.data.abnOrTaxId } : {}),
          },
        },
      },
    },
    include: { staffProfile: true },
  });

  await recordAuditLog({
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    action: "STAFF_UPDATED",
    entityType: "User",
    entityId: id,
    afterData: parsed.data,
  });

  return NextResponse.json({
    item: {
      id: updated.id,
      name: updated.name,
      email: updated.email,
      isActive: updated.isActive,
      role: updated.role,
      staffProfile: updated.staffProfile,
    },
  });
}
