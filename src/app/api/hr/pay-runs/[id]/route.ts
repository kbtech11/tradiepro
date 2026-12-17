import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { formatZodError } from "@/lib/utils";

const patchPayRunSchema = z.object({
  status: z.enum(["PENDING", "APPROVED", "PAID"]).optional(),
  itemUpdate: z
    .object({
      itemId: z.string(),
      bonusCents: z.number().int().min(0).optional(),
      deductionCents: z.number().int().min(0).optional(),
      reimbursementCents: z.number().int().min(0).optional(),
      paymentMethod: z.string().optional().nullable(),
      paymentReference: z.string().optional().nullable(),
      status: z.enum(["PENDING", "APPROVED", "PAID"]).optional(),
    })
    .optional(),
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
  const parsed = patchPayRunSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  if (parsed.data.itemUpdate) {
    const iu = parsed.data.itemUpdate;
    const existingItem = await prisma.payItem.findUnique({
      where: { id: iu.itemId, payRunId: id },
    });
    if (!existingItem) {
      return NextResponse.json({ error: "Pay item not found" }, { status: 404 });
    }
    const bonus = iu.bonusCents ?? existingItem.bonusCents;
    const deduction = iu.deductionCents ?? existingItem.deductionCents;
    const reimb = iu.reimbursementCents ?? existingItem.reimbursementCents;
    const totalCents = Math.max(0, existingItem.baseCents + bonus + reimb - deduction);

    await prisma.payItem.update({
      where: { id: iu.itemId },
      data: {
        bonusCents: bonus,
        deductionCents: deduction,
        reimbursementCents: reimb,
        totalCents,
        ...(iu.paymentMethod !== undefined ? { paymentMethod: iu.paymentMethod } : {}),
        ...(iu.paymentReference !== undefined ? { paymentReference: iu.paymentReference } : {}),
        ...(iu.status !== undefined ? { status: iu.status } : {}),
      },
    });
  }

  if (parsed.data.status) {
    await prisma.$transaction([
      prisma.payRun.update({
        where: { id },
        data: {
          status: parsed.data.status,
          ...(parsed.data.status === "APPROVED" ? { approvedById: auth.user.id } : {}),
          ...(parsed.data.status === "PAID" ? { paymentDate: new Date() } : {}),
        },
      }),
      prisma.payItem.updateMany({
        where: { payRunId: id },
        data: { status: parsed.data.status },
      }),
    ]);
  }

  // Recalculate pay run total
  const items = await prisma.payItem.findMany({ where: { payRunId: id } });
  const totalCents = items.reduce((sum, i) => sum + i.totalCents, 0);
  const updated = await prisma.payRun.update({
    where: { id },
    data: { totalCents },
    include: {
      items: {
        include: {
          staff: { select: { id: true, name: true, email: true, staffProfile: true } },
        },
      },
    },
  });

  await recordAuditLog({
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    action: "PAYRUN_UPDATED",
    entityType: "PayRun",
    entityId: id,
    afterData: { status: updated.status, totalCents },
  });

  return NextResponse.json({ item: updated });
}
