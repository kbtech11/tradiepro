import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { formatZodError } from "@/lib/utils";
import { FollowUpChannel } from "@prisma/client";

const stepSchema = z.object({
  stepOrder: z.number().int().min(1),
  channel: z.nativeEnum(FollowUpChannel),
  delayHours: z.number().int().min(0),
  subject: z.string().optional().nullable(),
  bodyTemplate: z.string().min(1, "Template body is required"),
  taskTitleTemplate: z.string().optional().nullable(),
});

const ruleSchema = z.object({
  name: z.string().min(1, "Rule name is required"),
  description: z.string().optional().nullable(),
  isActive: z.boolean().default(true),
  triggerStatuses: z
    .array(z.string())
    .min(1, "Select at least one trigger status"),
  delayMinutesFirst: z.number().int().min(0).default(60),
  quietHoursStart: z.string().default("20:00"),
  quietHoursEnd: z.string().default("08:00"),
  maxAttempts: z.number().int().min(1).max(20).default(4),
  stopOnBooked: z.boolean().default(true),
  stopOnLost: z.boolean().default(true),
  stopOnReply: z.boolean().default(true),
  stopOnUnsubscribe: z.boolean().default(true),
  steps: z.array(stepSchema).min(1, "At least one follow-up step is required"),
});

export async function GET() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const rules = await prisma.followUpRule.findMany({
    include: {
      steps: { orderBy: { stepOrder: "asc" } },
      runs: {
        include: {
          emailEvents: { select: { eventType: true } },
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  const items = rules.map((r) => {
    const totalRuns = r.runs.length;
    const activeRuns = r.runs.filter((run) => run.status === "ACTIVE").length;
    const recoveredLeads = r.runs.filter(
      (run) => run.status === "STOPPED_BOOKED" && run.attemptsCount > 0
    ).length;
    const recoveredRevenueCents = r.runs.reduce(
      (sum, run) => sum + run.recoveredRevenueCents,
      0
    );
    const nurtureCompleted = r.runs.filter(
      (run) => run.status === "COMPLETED_NURTURE"
    ).length;

    let sent = 0;
    let opened = 0;
    let clicked = 0;
    let replied = 0;
    for (const run of r.runs) {
      for (const ev of run.emailEvents) {
        if (ev.eventType === "SENT") sent++;
        if (ev.eventType === "OPEN") opened++;
        if (ev.eventType === "CLICK") clicked++;
        if (ev.eventType === "REPLY") replied++;
      }
    }

    return {
      id: r.id,
      name: r.name,
      description: r.description,
      isActive: r.isActive,
      triggerStatuses: r.triggerStatuses,
      delayMinutesFirst: r.delayMinutesFirst,
      quietHoursStart: r.quietHoursStart,
      quietHoursEnd: r.quietHoursEnd,
      maxAttempts: r.maxAttempts,
      stopOnBooked: r.stopOnBooked,
      stopOnLost: r.stopOnLost,
      stopOnReply: r.stopOnReply,
      stopOnUnsubscribe: r.stopOnUnsubscribe,
      steps: r.steps,
      performance: {
        totalRuns,
        activeRuns,
        recoveredLeads,
        recoveredRevenueCents,
        nurtureCompleted,
        sent,
        opened,
        clicked,
        replied,
      },
    };
  });

  return NextResponse.json({ items });
}

export async function POST(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json();
  const parsed = ruleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const { steps, ...ruleData } = parsed.data;
  const created = await prisma.followUpRule.create({
    data: {
      ...ruleData,
      steps: {
        create: steps.map((s, idx) => ({
          stepOrder: s.stepOrder || idx + 1,
          channel: s.channel,
          delayHours: s.delayHours,
          subject: s.subject || null,
          bodyTemplate: s.bodyTemplate,
          taskTitleTemplate: s.taskTitleTemplate || null,
        })),
      },
    },
    include: { steps: { orderBy: { stepOrder: "asc" } } },
  });

  await recordAuditLog({
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    action: "FOLLOWUP_RULE_CREATED",
    entityType: "FollowUpRule",
    entityId: created.id,
    afterData: { name: created.name },
  });

  return NextResponse.json({ item: created }, { status: 201 });
}
