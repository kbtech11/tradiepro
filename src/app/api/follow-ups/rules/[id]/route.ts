import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { formatZodError } from "@/lib/utils";
import { FollowUpChannel } from "@prisma/client";

const updateRuleSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional().nullable(),
  isActive: z.boolean().optional(),
  triggerStatuses: z.array(z.string()).min(1).optional(),
  delayMinutesFirst: z.number().int().min(0).optional(),
  quietHoursStart: z.string().optional(),
  quietHoursEnd: z.string().optional(),
  maxAttempts: z.number().int().min(1).max(20).optional(),
  steps: z
    .array(
      z.object({
        stepOrder: z.number().int().min(1),
        channel: z.nativeEnum(FollowUpChannel),
        delayHours: z.number().int().min(0),
        subject: z.string().optional().nullable(),
        bodyTemplate: z.string().min(1),
        taskTitleTemplate: z.string().optional().nullable(),
      })
    )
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
  const parsed = updateRuleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const { steps, ...data } = parsed.data;
  const updated = await prisma.$transaction(async (tx) => {
    if (steps) {
      await tx.followUpStep.deleteMany({ where: { ruleId: id } });
      await tx.followUpStep.createMany({
        data: steps.map((s, idx) => ({
          ruleId: id,
          stepOrder: s.stepOrder || idx + 1,
          channel: s.channel,
          delayHours: s.delayHours,
          subject: s.subject || null,
          bodyTemplate: s.bodyTemplate,
          taskTitleTemplate: s.taskTitleTemplate || null,
        })),
      });
    }
    return tx.followUpRule.update({
      where: { id },
      data,
      include: { steps: { orderBy: { stepOrder: "asc" } } },
    });
  });

  return NextResponse.json({ item: updated });
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  await prisma.followUpRule.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
