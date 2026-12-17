import { prisma } from "./prisma";
import { applyMergeFields } from "./merge-fields";
import { sendTransactionalEmail, sendSmsMessage } from "./integrations";
import { notifyAdmins, notifyUser } from "./notifications";
import { getCompanyProfileSetting, getLocalizationSettings } from "./settings";
import { decorateEmailHtmlWithTracking, encodeTrackingToken } from "./email-tracking";

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map((n) => Number(n));
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

export function getMinutesInTimezone(date: Date, timezone: string): number {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(date);
    const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
    const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
    return (h % 24) * 60 + m;
  } catch {
    return date.getUTCHours() * 60 + date.getUTCMinutes();
  }
}

/**
 * Checks whether a timestamp falls inside configured quiet hours (supports overnight wrap, e.g. 20:00 -> 08:00).
 */
export function isWithinQuietHours(
  date: Date,
  quietStart: string,
  quietEnd: string,
  timezone: string
): boolean {
  const startMin = parseMinutes(quietStart);
  const endMin = parseMinutes(quietEnd);
  if (startMin === endMin) return false;
  const nowMin = getMinutesInTimezone(date, timezone);
  if (startMin < endMin) {
    return nowMin >= startMin && nowMin < endMin;
  }
  return nowMin >= startMin || nowMin < endMin;
}

export function nextAllowedSendTime(
  from: Date,
  quietStart: string,
  quietEnd: string,
  timezone: string
): Date {
  if (!isWithinQuietHours(from, quietStart, quietEnd, timezone)) {
    return from;
  }
  // Advance in 30-minute increments up to 24h until outside quiet hours
  let candidate = new Date(from.getTime() + 30 * 60 * 1000);
  for (let i = 0; i < 48; i++) {
    if (!isWithinQuietHours(candidate, quietStart, quietEnd, timezone)) {
      return candidate;
    }
    candidate = new Date(candidate.getTime() + 30 * 60 * 1000);
  }
  return candidate;
}

async function tagLeadAsNurture(leadId: string, email: string | null) {
  const lead = await prisma.lead.findUnique({
    where: { id: leadId },
    select: { id: true, name: true, phone: true, source: true, tags: true },
  });
  if (lead) {
    const nextTags = lead.tags.includes("Nurture")
      ? lead.tags
      : [...lead.tags, "Nurture"];
    await prisma.lead.update({
      where: { id: lead.id },
      data: { tags: nextTags },
    });
    await prisma.leadActivity.create({
      data: {
        leadId: lead.id,
        type: "SYSTEM",
        title: "Follow-up sequence finished — tagged Nurture",
        details: "Lead retained in database for future email campaigns.",
      },
    });
  }

  if (email) {
    const normalized = email.toLowerCase().trim();
    const existingContact = await prisma.contact.findUnique({
      where: { email: normalized },
    });
    if (existingContact) {
      const nextTags = existingContact.tags.includes("Nurture")
        ? existingContact.tags
        : [...existingContact.tags, "Nurture"];
      await prisma.contact.update({
        where: { id: existingContact.id },
        data: { tags: nextTags },
      });
    } else if (lead) {
      const parts = lead.name.trim().split(/\s+/);
      await prisma.contact.create({
        data: {
          email: normalized,
          firstName: parts[0] || "",
          lastName: parts.slice(1).join(" ") || "",
          phone: lead.phone,
          source: lead.source,
          leadId: lead.id,
          tags: ["Nurture"],
        },
      });
    }
  }
}

export async function processDueFollowUpRuns(): Promise<{
  processed: number;
  deferredQuietHours: number;
  completedNurture: number;
  stopped: number;
}> {
  const now = new Date();
  const [company, loc] = await Promise.all([
    getCompanyProfileSetting(),
    getLocalizationSettings(),
  ]);
  const appUrl = process.env.APP_URL || "http://localhost:3000";

  const dueRuns = await prisma.followUpRun.findMany({
    where: {
      status: "ACTIVE",
      nextRunAt: { lte: now },
    },
    include: {
      rule: { include: { steps: { orderBy: { stepOrder: "asc" } } } },
      lead: {
        include: {
          serviceType: true,
          assignedStaff: { select: { id: true, name: true } },
        },
      },
      quote: {
        include: {
          client: true,
        },
      },
    },
    take: 50,
  });

  let processed = 0;
  let deferredQuietHours = 0;
  let completedNurture = 0;
  let stopped = 0;

  for (const run of dueRuns) {
    const lead = run.lead;
    if (!run.rule.isActive) continue;

    // 1. Re-evaluate stop conditions before executing
    if (!lead || lead.deletedAt) {
      await prisma.followUpRun.update({
        where: { id: run.id },
        data: { status: "STOPPED_LOST", stopReason: "Lead missing or deleted", nextRunAt: null },
      });
      stopped++;
      continue;
    }

    if (lead.followUpPaused) {
      await prisma.followUpRun.update({
        where: { id: run.id },
        data: { status: "PAUSED", stopReason: "Paused by staff" },
      });
      stopped++;
      continue;
    }

    if (run.rule.stopOnBooked && (lead.status === "BOOKED" || lead.status === "WON")) {
      await prisma.followUpRun.update({
        where: { id: run.id },
        data: {
          status: "STOPPED_BOOKED",
          stopReason: `Lead status is ${lead.status}`,
          nextRunAt: null,
          ...(run.attemptsCount > 0 && lead.estimatedValueCents
            ? { recoveredRevenueCents: lead.estimatedValueCents }
            : {}),
        },
      });
      stopped++;
      continue;
    }

    if (run.rule.stopOnLost && lead.status === "LOST") {
      await prisma.followUpRun.update({
        where: { id: run.id },
        data: { status: "STOPPED_LOST", stopReason: "Lead marked Lost", nextRunAt: null },
      });
      stopped++;
      continue;
    }

    if (lead.email) {
      const normalizedEmail = lead.email.toLowerCase().trim();
      const [suppressed, contact] = await Promise.all([
        prisma.suppression.findUnique({ where: { email: normalizedEmail } }),
        prisma.contact.findUnique({ where: { email: normalizedEmail } }),
      ]);
      if (suppressed || contact?.unsubscribedAt) {
        await prisma.followUpRun.update({
          where: { id: run.id },
          data: {
            status: "STOPPED_UNSUBSCRIBED",
            stopReason: "Contact suppressed or unsubscribed",
            nextRunAt: null,
          },
        });
        stopped++;
        continue;
      }
    }

    // 2. Check max attempts or missing step
    const step = run.rule.steps.find((s) => s.stepOrder === run.currentStepOrder);
    if (!step || run.attemptsCount >= run.rule.maxAttempts) {
      await prisma.followUpRun.update({
        where: { id: run.id },
        data: {
          status: "COMPLETED_NURTURE",
          stopReason: "Sequence completed unbooked",
          nextRunAt: null,
        },
      });
      await tagLeadAsNurture(lead.id, lead.email);
      completedNurture++;
      continue;
    }

    // 3. Respect quiet hours in company timezone (EMAIL & SMS)
    if (
      (step.channel === "EMAIL" || step.channel === "SMS") &&
      isWithinQuietHours(now, run.rule.quietHoursStart, run.rule.quietHoursEnd, loc.timezone)
    ) {
      const deferred = nextAllowedSendTime(
        now,
        run.rule.quietHoursStart,
        run.rule.quietHoursEnd,
        loc.timezone
      );
      await prisma.followUpRun.update({
        where: { id: run.id },
        data: { nextRunAt: deferred },
      });
      deferredQuietHours++;
      continue;
    }

    // 4. Build merge context
    const ctx: Record<string, string | number | null | undefined> = {
      "lead.name": lead.name,
      "lead.email": lead.email,
      "lead.phone": lead.phone,
      "lead.address": lead.address,
      "client.name": run.quote?.client?.name || lead.name,
      "service.name": lead.serviceType?.name || "Trade Service",
      "company.name": company.companyName,
      "company.phone": company.phone || "",
      "quote.number": run.quote?.quoteNumber || "",
      "quote.total": run.quote ? `$${(run.quote.totalCents / 100).toFixed(2)}` : "",
    };

    const renderedBody = applyMergeFields(step.bodyTemplate, ctx);
    const renderedSubject = step.subject
      ? applyMergeFields(step.subject, ctx)
      : `Following up from ${company.companyName}`;

    // 5. Execute step channel
    if (step.channel === "EMAIL") {
      if (lead.email) {
        const token = encodeTrackingToken({
          kind: "followup",
          followUpRunId: run.id,
          leadId: lead.id,
          email: lead.email,
        });
        const html = decorateEmailHtmlWithTracking({
          html: renderedBody,
          token,
          appUrl,
          companyName: company.companyName,
          physicalAddress: company.physicalAddressFooter || company.address,
        });

        const res = await sendTransactionalEmail({
          to: lead.email,
          subject: renderedSubject,
          html,
        }).catch((err) => ({
          sent: false,
          skippedReason: err instanceof Error ? err.message : "Email send failed",
        }));

        if (res.sent) {
          await prisma.emailEvent.create({
            data: {
              followUpRunId: run.id,
              leadId: lead.id,
              eventType: "SENT",
            },
          });
        }
        await prisma.leadActivity.create({
          data: {
            leadId: lead.id,
            type: res.sent ? "EMAIL_SENT" : "FOLLOW_UP",
            title: res.sent
              ? `Auto follow-up email sent: ${renderedSubject}`
              : `Auto follow-up email skipped (${res.skippedReason || "not connected"})`,
            details: renderedBody.replace(/<[^>]+>/g, "").slice(0, 400),
          },
        });
      } else {
        await prisma.leadActivity.create({
          data: {
            leadId: lead.id,
            type: "FOLLOW_UP",
            title: "Auto follow-up email skipped (no lead email)",
          },
        });
      }
    } else if (step.channel === "SMS") {
      if (lead.phone) {
        const plain = renderedBody.replace(/<[^>]+>/g, "");
        const res = await sendSmsMessage({
          to: lead.phone,
          body: plain,
        }).catch((err) => ({
          sent: false,
          skippedReason: err instanceof Error ? err.message : "SMS send failed",
        }));
        await prisma.leadActivity.create({
          data: {
            leadId: lead.id,
            type: res.sent ? "SMS_SENT" : "FOLLOW_UP",
            title: res.sent
              ? "Auto follow-up SMS sent"
              : `Auto follow-up SMS skipped (${res.skippedReason || "not connected"})`,
            details: plain.slice(0, 300),
          },
        });
      }
    } else if (step.channel === "TASK") {
      const taskTitle = step.taskTitleTemplate
        ? applyMergeFields(step.taskTitleTemplate, ctx)
        : `Follow-up task: ${lead.name}`;
      if (lead.assignedStaffId) {
        await notifyUser({
          userId: lead.assignedStaffId,
          type: "FOLLOW_UP_DUE",
          title: taskTitle,
          message: renderedBody.replace(/<[^>]+>/g, "").slice(0, 200),
          linkUrl: `/crm?lead=${lead.id}`,
          sendEmail: false,
        }).catch(() => undefined);
      } else {
        await notifyAdmins({
          type: "FOLLOW_UP_DUE",
          title: taskTitle,
          message: renderedBody.replace(/<[^>]+>/g, "").slice(0, 200),
          linkUrl: `/crm?lead=${lead.id}`,
          sendEmail: false,
        }).catch(() => undefined);
      }
      await prisma.leadActivity.create({
        data: {
          leadId: lead.id,
          type: "FOLLOW_UP",
          title: `Task created: ${taskTitle}`,
          details: renderedBody.replace(/<[^>]+>/g, "").slice(0, 300),
        },
      });
    }

    // 6. Schedule next step or finalize as Nurture
    const nextStep = run.rule.steps.find((s) => s.stepOrder > step.stepOrder);
    const nextAttempts = run.attemptsCount + 1;

    if (!nextStep || nextAttempts >= run.rule.maxAttempts) {
      await prisma.followUpRun.update({
        where: { id: run.id },
        data: {
          attemptsCount: nextAttempts,
          lastRunAt: now,
          status: "COMPLETED_NURTURE",
          stopReason: "Sequence finished unbooked",
          nextRunAt: null,
        },
      });
      await tagLeadAsNurture(lead.id, lead.email);
      completedNurture++;
    } else {
      const nextAt = new Date(now.getTime() + nextStep.delayHours * 60 * 60 * 1000);
      await prisma.followUpRun.update({
        where: { id: run.id },
        data: {
          attemptsCount: nextAttempts,
          lastRunAt: now,
          currentStepOrder: nextStep.stepOrder,
          nextRunAt: nextAt,
        },
      });
    }
    processed++;
  }

  return { processed, deferredQuietHours, completedNurture, stopped };
}
