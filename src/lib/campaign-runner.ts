import { prisma } from "./prisma";
import { applyMergeFields } from "./merge-fields";
import { decorateEmailHtmlWithTracking, encodeTrackingToken } from "./email-tracking";
import { sendTransactionalEmail } from "./integrations";
import { getCompanyProfileSetting } from "./settings";
import { resolveSegmentContacts, type SegmentFilterRules } from "./marketing-segments";

export async function queueCampaignSend(params: {
  campaignId: string;
  scheduledAt?: Date | null;
}) {
  const campaign = await prisma.campaign.findUnique({
    where: { id: params.campaignId },
    include: { segment: true },
  });
  if (!campaign || campaign.deletedAt) {
    throw new Error("Campaign not found.");
  }

  // Gather eligible contacts
  let contacts;
  if (campaign.listId) {
    const members = await prisma.contactListMember.findMany({
      where: { listId: campaign.listId },
      include: { contact: true },
    });
    contacts = members
      .map((m) => m.contact)
      .filter((c) => !c.deletedAt && !c.unsubscribedAt && c.consentGiven);
  } else if (campaign.segment) {
    contacts = await resolveSegmentContacts(
      (campaign.segment.filterRules as SegmentFilterRules) || {}
    );
  } else {
    contacts = await prisma.contact.findMany({
      where: { deletedAt: null, unsubscribedAt: null, consentGiven: true },
    });
  }

  // Exclude suppressed emails
  const suppressions = await prisma.suppression.findMany({
    select: { email: true },
  });
  const suppressedSet = new Set(suppressions.map((s) => s.email.toLowerCase()));

  const eligible = contacts.filter(
    (c) => !suppressedSet.has(c.email.toLowerCase())
  );

  // Create recipient rows idempotently
  let createdCount = 0;
  for (const contact of eligible) {
    const existing = await prisma.campaignRecipient.findUnique({
      where: {
        campaignId_contactId: {
          campaignId: campaign.id,
          contactId: contact.id,
        },
      },
    });
    if (!existing) {
      await prisma.campaignRecipient.create({
        data: {
          campaignId: campaign.id,
          contactId: contact.id,
          email: contact.email.toLowerCase(),
          status: "PENDING",
        },
      });
      createdCount++;
    }
  }

  const totalRecipients = await prisma.campaignRecipient.count({
    where: { campaignId: campaign.id },
  });

  const isScheduledFuture =
    params.scheduledAt && params.scheduledAt.getTime() > Date.now() + 30_000;

  await prisma.campaign.update({
    where: { id: campaign.id },
    data: {
      status: isScheduledFuture ? "SCHEDULED" : "SENDING",
      scheduledAt: params.scheduledAt ?? null,
      startedAt: isScheduledFuture ? null : campaign.startedAt ?? new Date(),
      totalRecipients,
    },
  });

  await prisma.backgroundJob.create({
    data: {
      type: "CAMPAIGN_BATCH",
      payload: { campaignId: campaign.id },
      status: "PENDING",
      runAt: isScheduledFuture ? params.scheduledAt! : new Date(),
    },
  });

  return { totalRecipients, createdCount, status: isScheduledFuture ? "SCHEDULED" : "SENDING" };
}

export async function processCampaignBatch(
  campaignId: string,
  batchSize = 25
): Promise<{ sent: number; failed: number; remaining: number }> {
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
  });
  if (!campaign || campaign.deletedAt) {
    return { sent: 0, failed: 0, remaining: 0 };
  }
  if (campaign.status === "PAUSED" || campaign.status === "CANCELLED" || campaign.status === "COMPLETED") {
    return { sent: 0, failed: 0, remaining: 0 };
  }

  if (campaign.status === "SCHEDULED") {
    if (campaign.scheduledAt && campaign.scheduledAt > new Date()) {
      return { sent: 0, failed: 0, remaining: campaign.totalRecipients };
    }
    await prisma.campaign.update({
      where: { id: campaign.id },
      data: { status: "SENDING", startedAt: new Date() },
    });
  }

  const [company, suppressions] = await Promise.all([
    getCompanyProfileSetting(),
    prisma.suppression.findMany({ select: { email: true } }),
  ]);
  const suppressedSet = new Set(suppressions.map((s) => s.email.toLowerCase()));
  const appUrl = process.env.APP_URL || "http://localhost:3000";

  const batch = await prisma.campaignRecipient.findMany({
    where: { campaignId: campaign.id, status: "PENDING" },
    include: { contact: true },
    take: batchSize,
  });

  let sent = 0;
  let failed = 0;

  for (const rec of batch) {
    if (suppressedSet.has(rec.email.toLowerCase()) || rec.contact.unsubscribedAt) {
      await prisma.campaignRecipient.update({
        where: { id: rec.id },
        data: { status: "UNSUBSCRIBED" },
      });
      continue;
    }

    const ctx: Record<string, string | number | null | undefined> = {
      "contact.firstName": rec.contact.firstName || "there",
      "contact.lastName": rec.contact.lastName || "",
      "contact.email": rec.contact.email,
      "contact.company": rec.contact.company || "",
      "company.name": company.companyName,
      "company.phone": company.phone || "",
    };

    const subject = applyMergeFields(campaign.subject, ctx);
    const body = applyMergeFields(campaign.bodyHtml, ctx);

    const token = encodeTrackingToken({
      kind: "campaign",
      campaignId: campaign.id,
      recipientId: rec.id,
      contactId: rec.contactId,
      leadId: rec.contact.leadId || undefined,
      email: rec.email,
    });

    const html = decorateEmailHtmlWithTracking({
      html: body,
      token,
      appUrl,
      companyName: company.companyName,
      physicalAddress: company.physicalAddressFooter || company.address,
      includeUnsubscribe: true,
    });

    try {
      const res = await sendTransactionalEmail({
        to: rec.email,
        subject,
        html,
        fromName: campaign.fromName,
        fromEmail: campaign.fromEmail,
      });

      if (!res.sent) {
        await prisma.campaignRecipient.update({
          where: { id: rec.id },
          data: {
            status: "FAILED",
            errorMessage: res.skippedReason || "Email provider not connected",
          },
        });
        failed++;
        continue;
      }

      await prisma.$transaction([
        prisma.campaignRecipient.update({
          where: { id: rec.id },
          data: { status: "SENT", sentAt: new Date() },
        }),
        prisma.campaign.update({
          where: { id: campaign.id },
          data: { sentCount: { increment: 1 } },
        }),
        prisma.emailEvent.create({
          data: {
            campaignId: campaign.id,
            recipientId: rec.id,
            contactId: rec.contactId,
            leadId: rec.contact.leadId || null,
            eventType: "SENT",
          },
        }),
      ]);
      sent++;
    } catch (err) {
      await prisma.campaignRecipient.update({
        where: { id: rec.id },
        data: {
          status: "FAILED",
          errorMessage: err instanceof Error ? err.message : "Send failed",
        },
      });
      failed++;
    }
  }

  const remaining = await prisma.campaignRecipient.count({
    where: { campaignId: campaign.id, status: "PENDING" },
  });

  if (remaining === 0) {
    await prisma.campaign.update({
      where: { id: campaign.id },
      data: { status: "COMPLETED", completedAt: new Date() },
    });
  } else {
    // Queue next throttled batch in 5 seconds
    await prisma.backgroundJob.create({
      data: {
        type: "CAMPAIGN_BATCH",
        payload: { campaignId: campaign.id },
        status: "PENDING",
        runAt: new Date(Date.now() + 5000),
      },
    });
  }

  return { sent, failed, remaining };
}
