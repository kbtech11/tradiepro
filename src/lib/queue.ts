import { prisma } from "./prisma";
import { processDueFollowUpRuns } from "./follow-up-runner";
import { processCampaignBatch } from "./campaign-runner";
import { syncGoogleAdsStats, syncMetaAdsStats } from "./ads-sync";
import { notifyAdmins } from "./notifications";
import { sendTransactionalEmail } from "./integrations";
import { getCompanyProfileSetting, getSettingValue } from "./settings";
import { nextSequenceNumber } from "./sequences";
import { formatCurrency } from "./timezone";

export async function enqueueBackgroundJob(params: {
  type: string;
  payload: object;
  runAt?: Date;
  maxAttempts?: number;
}) {
  return prisma.backgroundJob.create({
    data: {
      type: params.type,
      payload: params.payload,
      runAt: params.runAt ?? new Date(),
      maxAttempts: params.maxAttempts ?? 5,
      status: "PENDING",
    },
  });
}

export async function processPendingBackgroundJobs(limit = 20): Promise<{
  processed: number;
  failed: number;
}> {
  const now = new Date();
  const jobs = await prisma.backgroundJob.findMany({
    where: {
      status: "PENDING",
      runAt: { lte: now },
    },
    orderBy: { runAt: "asc" },
    take: limit,
  });

  let processed = 0;
  let failed = 0;

  for (const job of jobs) {
    // Optimistically claim
    const claimed = await prisma.backgroundJob.updateMany({
      where: { id: job.id, status: "PENDING" },
      data: { status: "PROCESSING", lockedAt: now },
    });
    if (claimed.count === 0) continue;

    try {
      const payload = (job.payload as Record<string, unknown>) || {};
      if (job.type === "CAMPAIGN_BATCH" && typeof payload.campaignId === "string") {
        await processCampaignBatch(payload.campaignId, 25);
      } else if (job.type === "FOLLOW_UP_TICK") {
        await processDueFollowUpRuns();
      } else if (job.type === "AD_SYNC") {
        await syncMetaAdsStats();
        await syncGoogleAdsStats();
      }

      await prisma.backgroundJob.update({
        where: { id: job.id },
        data: { status: "COMPLETED", completedAt: new Date() },
      });
      processed++;
    } catch (err) {
      const attempts = job.attempts + 1;
      const isDead = attempts >= job.maxAttempts;
      await prisma.backgroundJob.update({
        where: { id: job.id },
        data: {
          status: isDead ? "DEAD" : "PENDING",
          attempts,
          lastError: err instanceof Error ? err.message : "Job execution error",
          runAt: isDead
            ? job.runAt
            : new Date(Date.now() + Math.pow(2, attempts) * 30 * 1000),
        },
      });
      failed++;
    }
  }

  return { processed, failed };
}

export async function processStaffDocumentExpiryAlerts(): Promise<number> {
  const notifSetting = await getSettingValue<{ notifyOnDocumentExpiryDays?: number }>(
    "notification_settings",
    { notifyOnDocumentExpiryDays: 30 }
  );
  const days = notifSetting.notifyOnDocumentExpiryDays ?? 30;
  const horizon = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

  const expiring = await prisma.staffDocument.findMany({
    where: {
      deletedAt: null,
      expiresAt: { lte: horizon },
      expiryAlertSentAt: null,
    },
    include: {
      staffProfile: {
        include: { user: { select: { name: true } } },
      },
    },
    take: 25,
  });

  for (const doc of expiring) {
    await notifyAdmins({
      type: "DOCUMENT_EXPIRING",
      title: `Staff Document Expiring: ${doc.title}`,
      message: `${doc.staffProfile.user.name}'s ${doc.docType} expires on ${doc.expiresAt?.toISOString().slice(0, 10)}.`,
      linkUrl: "/hr",
      sendEmail: true,
    }).catch(() => undefined);

    await prisma.staffDocument.update({
      where: { id: doc.id },
      data: { expiryAlertSentAt: new Date() },
    });
  }

  return expiring.length;
}

export async function processOverdueAndRecurringInvoices(): Promise<{
  markedOverdue: number;
  remindersSent: number;
  recurringCreated: number;
}> {
  const now = new Date();
  const company = await getCompanyProfileSetting();

  // 1. Mark overdue invoices
  const overdueUpdate = await prisma.invoice.updateMany({
    where: {
      deletedAt: null,
      dueDate: { lt: now },
      status: { in: ["SENT", "VIEWED", "PARTIALLY_PAID"] },
    },
    data: { status: "OVERDUE" },
  });

  // 2. Automatic payment reminders (max once every 7 days, up to 3 reminders)
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const needReminder = await prisma.invoice.findMany({
    where: {
      deletedAt: null,
      status: "OVERDUE",
      reminderCount: { lt: 3 },
      OR: [{ lastReminderSentAt: null }, { lastReminderSentAt: { lte: sevenDaysAgo } }],
    },
    include: { client: true },
    take: 20,
  });

  let remindersSent = 0;
  for (const inv of needReminder) {
    const balance = Math.max(0, inv.totalCents - inv.amountPaidCents);
    if (balance <= 0 || !inv.client.email) continue;
    const res = await sendTransactionalEmail({
      to: inv.client.email,
      subject: `Payment Reminder: Invoice ${inv.invoiceNumber} — ${company.companyName}`,
      html: `<p>Hi ${inv.client.name},</p><p>This is a friendly reminder that invoice <strong>${inv.invoiceNumber}</strong> has an outstanding balance of <strong>${formatCurrency(balance)}</strong> (due ${inv.dueDate.toISOString().slice(0, 10)}).</p>`,
    }).catch(() => ({ sent: false }));

    if (res.sent) {
      await prisma.invoice.update({
        where: { id: inv.id },
        data: {
          lastReminderSentAt: now,
          reminderCount: { increment: 1 },
        },
      });
      remindersSent++;
    }
  }

  // 3. Recurring invoices due
  const recurringDue = await prisma.invoice.findMany({
    where: {
      deletedAt: null,
      isRecurring: true,
      nextRecurringDate: { lte: now },
    },
    include: { items: true },
    take: 10,
  });

  let recurringCreated = 0;
  for (const src of recurringDue) {
    const nextDate = new Date(src.nextRecurringDate || now);
    if (src.recurringInterval === "WEEKLY") nextDate.setDate(nextDate.getDate() + 7);
    else if (src.recurringInterval === "FORTNIGHTLY") nextDate.setDate(nextDate.getDate() + 14);
    else if (src.recurringInterval === "QUARTERLY") nextDate.setMonth(nextDate.getMonth() + 3);
    else nextDate.setMonth(nextDate.getMonth() + 1);

    await prisma.$transaction(async (tx) => {
      const invoiceNumber = await nextSequenceNumber("INVOICE", tx);
      await tx.invoice.create({
        data: {
          invoiceNumber,
          invoiceType: "STANDARD",
          clientId: src.clientId,
          jobId: src.jobId,
          status: "DRAFT",
          issueDate: now,
          dueDate: new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000),
          subtotalCents: src.subtotalCents,
          discountCents: src.discountCents,
          taxName: src.taxName,
          taxRatePercent: src.taxRatePercent,
          taxCents: src.taxCents,
          totalCents: src.totalCents,
          notes: src.notes,
          items: {
            create: src.items.map((it) => ({
              sortOrder: it.sortOrder,
              description: it.description,
              quantity: it.quantity,
              unitPriceCents: it.unitPriceCents,
              totalCents: it.totalCents,
              taxable: it.taxable,
            })),
          },
        },
      });
      await tx.invoice.update({
        where: { id: src.id },
        data: { nextRecurringDate: nextDate },
      });
    });
    recurringCreated++;
  }

  return {
    markedOverdue: overdueUpdate.count,
    remindersSent,
    recurringCreated,
  };
}

export async function runPeriodicMaintenanceTick() {
  const queue = await processPendingBackgroundJobs(25);
  const followUps = await processDueFollowUpRuns();
  const docAlerts = await processStaffDocumentExpiryAlerts();
  const invoices = await processOverdueAndRecurringInvoices();
  return { queue, followUps, docAlerts, invoices };
}
