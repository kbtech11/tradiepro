import { prisma } from "./prisma";
import { syncFollowUpForLeadStatus } from "./follow-up-triggers";
import { notifyAdmins, notifyUser } from "./notifications";
import { dispatchConversionEvent } from "./conversion-events";
import { dispatchOutboundWebhook } from "./integrations";
import type { LeadSource, LeadStatus } from "@prisma/client";

export interface IngestLeadInput {
  name: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  serviceTypeId?: string | null;
  description?: string | null;
  status?: LeadStatus;
  source?: LeadSource;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
  gclid?: string | null;
  fbclid?: string | null;
  adCampaignId?: string | null;
  adSetId?: string | null;
  adId?: string | null;
  assignedStaffId?: string | null;
  createdById?: string | null;
  tags?: string[];
  estimatedValueCents?: number;
  nextFollowUpAt?: Date | null;
}

export async function createIngestedLead(input: IngestLeadInput) {
  const normalizedEmail = input.email ? input.email.trim().toLowerCase() : null;

  const lead = await prisma.lead.create({
    data: {
      name: input.name.trim(),
      phone: input.phone?.trim() || null,
      email: normalizedEmail,
      address: input.address?.trim() || null,
      serviceTypeId: input.serviceTypeId || null,
      description: input.description?.trim() || null,
      status: input.status ?? "NEW",
      source: input.source ?? "OTHER",
      utmSource: input.utmSource || null,
      utmMedium: input.utmMedium || null,
      utmCampaign: input.utmCampaign || null,
      utmContent: input.utmContent || null,
      utmTerm: input.utmTerm || null,
      gclid: input.gclid || null,
      fbclid: input.fbclid || null,
      adCampaignId: input.adCampaignId || null,
      adSetId: input.adSetId || null,
      adId: input.adId || null,
      assignedStaffId: input.assignedStaffId || null,
      createdById: input.createdById || null,
      tags: input.tags ?? [],
      estimatedValueCents: input.estimatedValueCents ?? 0,
      nextFollowUpAt: input.nextFollowUpAt ?? null,
      activities: {
        create: {
          userId: input.createdById || null,
          type: "SYSTEM",
          title: "Lead created",
          details: `Source: ${input.source ?? "OTHER"}`,
        },
      },
    },
  });

  // Sync to Marketing Contact table for campaigns & suppression tracking
  if (normalizedEmail) {
    const parts = input.name.trim().split(/\s+/);
    const firstName = parts[0] || "";
    const lastName = parts.slice(1).join(" ") || "";
    await prisma.contact.upsert({
      where: { email: normalizedEmail },
      update: {
        firstName: firstName || undefined,
        lastName: lastName || undefined,
        phone: input.phone || undefined,
        leadId: lead.id,
      },
      create: {
        email: normalizedEmail,
        firstName,
        lastName,
        phone: input.phone || null,
        source: input.source ?? "OTHER",
        leadId: lead.id,
        tags: input.tags ?? [],
      },
    });
  }

  // Trigger follow-up engine if applicable
  await syncFollowUpForLeadStatus(lead.id, lead.status).catch(() => undefined);

  // Notifications
  if (lead.assignedStaffId) {
    await notifyUser({
      userId: lead.assignedStaffId,
      type: "NEW_LEAD",
      title: `New Lead: ${lead.name}`,
      message: `${lead.source} lead assigned to you.`,
      linkUrl: `/crm?lead=${lead.id}`,
    }).catch(() => undefined);
  } else {
    await notifyAdmins({
      type: "NEW_LEAD",
      title: `New Lead: ${lead.name}`,
      message: `Inbound ${lead.source} lead received.`,
      linkUrl: `/crm?lead=${lead.id}`,
    }).catch(() => undefined);
  }

  // Best-effort conversion event & outbound webhook
  await dispatchConversionEvent({
    eventName: "Lead",
    leadId: lead.id,
    email: lead.email,
    phone: lead.phone,
    valueCents: lead.estimatedValueCents,
    fbclid: lead.fbclid,
    gclid: lead.gclid,
  }).catch(() => undefined);

  await dispatchOutboundWebhook("lead.created", {
    leadId: lead.id,
    name: lead.name,
    source: lead.source,
    status: lead.status,
  }).catch(() => undefined);

  return lead;
}
