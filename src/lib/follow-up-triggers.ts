import { prisma } from "./prisma";
import type { Prisma } from "@prisma/client";

/**
 * Evaluates whether a lead should enter or stop an auto follow-up sequence.
 */
export async function syncFollowUpForLeadStatus(
  leadId: string,
  newStatus: string,
  tx?: Prisma.TransactionClient
) {
  const db = tx ?? prisma;

  // Stop conditions: BOOKED or LOST immediately stop active runs
  if (newStatus === "BOOKED" || newStatus === "WON") {
    const leadForValue = await db.lead.findUnique({
      where: { id: leadId },
      select: { estimatedValueCents: true },
    });
    const activeRuns = await db.followUpRun.findMany({
      where: { leadId, status: { in: ["ACTIVE", "PAUSED"] } },
      select: { id: true, attemptsCount: true },
    });
    for (const run of activeRuns) {
      await db.followUpRun.update({
        where: { id: run.id },
        data: {
          status: "STOPPED_BOOKED",
          stopReason: `Lead status changed to ${newStatus}`,
          nextRunAt: null,
          ...(run.attemptsCount > 0 && leadForValue?.estimatedValueCents
            ? { recoveredRevenueCents: leadForValue.estimatedValueCents }
            : {}),
        },
      });
    }
    return;
  }

  if (newStatus === "LOST") {
    await db.followUpRun.updateMany({
      where: { leadId, status: { in: ["ACTIVE", "PAUSED"] } },
      data: {
        status: "STOPPED_LOST",
        stopReason: "Lead marked Lost",
        nextRunAt: null,
      },
    });
    return;
  }

  const lead = await db.lead.findUnique({
    where: { id: leadId },
    select: { id: true, email: true, followUpPaused: true, deletedAt: true },
  });
  if (!lead || lead.deletedAt || lead.followUpPaused) return;

  // Check suppression list if email exists
  if (lead.email) {
    const suppressed = await db.suppression.findUnique({
      where: { email: lead.email.toLowerCase().trim() },
    });
    if (suppressed) return;
  }

  // Find active matching rules for this status
  const rules = await db.followUpRule.findMany({
    where: {
      isActive: true,
      triggerStatuses: { has: newStatus },
    },
    include: { steps: { orderBy: { stepOrder: "asc" } } },
  });

  for (const rule of rules) {
    if (rule.steps.length === 0) continue;
    const existing = await db.followUpRun.findFirst({
      where: {
        ruleId: rule.id,
        leadId: lead.id,
        status: { in: ["ACTIVE", "PAUSED"] },
      },
    });
    if (existing) continue;

    const firstDelayMins = rule.delayMinutesFirst ?? 60;
    const nextRunAt = new Date(Date.now() + firstDelayMins * 60 * 1000);

    await db.followUpRun.create({
      data: {
        ruleId: rule.id,
        leadId: lead.id,
        currentStepOrder: rule.steps[0].stepOrder,
        attemptsCount: 0,
        status: "ACTIVE",
        nextRunAt,
      },
    });
  }
}

export async function stopFollowUpsOnReplyOrUnsubscribe(params: {
  leadId?: string | null;
  email?: string | null;
  reason: "REPLIED" | "UNSUBSCRIBED";
}) {
  const status =
    params.reason === "REPLIED" ? "STOPPED_REPLIED" : "STOPPED_UNSUBSCRIBED";
  const stopReason =
    params.reason === "REPLIED" ? "Client replied" : "Client unsubscribed";

  if (params.leadId) {
    await prisma.followUpRun.updateMany({
      where: { leadId: params.leadId, status: { in: ["ACTIVE", "PAUSED"] } },
      data: { status, stopReason, nextRunAt: null },
    });
  }

  if (params.email) {
    const normalized = params.email.toLowerCase().trim();
    const leads = await prisma.lead.findMany({
      where: { email: normalized, deletedAt: null },
      select: { id: true },
    });
    if (leads.length > 0) {
      await prisma.followUpRun.updateMany({
        where: {
          leadId: { in: leads.map((l) => l.id) },
          status: { in: ["ACTIVE", "PAUSED"] },
        },
        data: { status, stopReason, nextRunAt: null },
      });
    }
  }
}
