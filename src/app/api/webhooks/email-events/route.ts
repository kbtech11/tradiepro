import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { stopFollowUpsOnReplyOrUnsubscribe } from "@/lib/follow-up-triggers";
import { formatZodError } from "@/lib/utils";

const eventSchema = z.object({
  email: z.string().email(),
  eventType: z.enum(["DELIVERED", "BOUNCE", "COMPLAINT", "REPLY"]),
  campaignId: z.string().optional().nullable(),
  reason: z.string().optional().nullable(),
});

/**
 * Webhook for email provider bounce/complaint/reply notifications.
 * Can be secured with CRON_SECRET or x-webhook-secret if set.
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  const headerSecret = req.headers.get("x-webhook-secret") || req.headers.get("authorization")?.replace("Bearer ", "");
  if (secret && headerSecret && headerSecret !== secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const events = Array.isArray(body) ? body : [body];

  let processed = 0;
  for (const item of events) {
    const parsed = eventSchema.safeParse(item);
    if (!parsed.success) {
      if (!Array.isArray(body)) {
        return NextResponse.json(formatZodError(parsed.error), { status: 400 });
      }
      continue;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const contact = await prisma.contact.findUnique({ where: { email } });
    const lead = await prisma.lead.findFirst({
      where: { email, deletedAt: null },
      orderBy: { createdAt: "desc" },
    });

    await prisma.emailEvent.create({
      data: {
        campaignId: parsed.data.campaignId || null,
        contactId: contact?.id || null,
        leadId: lead?.id || null,
        eventType: parsed.data.eventType,
        metadata: parsed.data.reason ? { reason: parsed.data.reason } : undefined,
      },
    });

    if (parsed.data.eventType === "BOUNCE" || parsed.data.eventType === "COMPLAINT") {
      await prisma.suppression.upsert({
        where: { email },
        update: {
          reason: parsed.data.eventType === "BOUNCE" ? "BOUNCE" : "COMPLAINT",
          source: "webhook",
        },
        create: {
          email,
          reason: parsed.data.eventType === "BOUNCE" ? "BOUNCE" : "COMPLAINT",
          source: "webhook",
        },
      });
      await stopFollowUpsOnReplyOrUnsubscribe({
        leadId: lead?.id,
        email,
        reason: "UNSUBSCRIBED",
      });
      if (parsed.data.campaignId) {
        await prisma.campaign.update({
          where: { id: parsed.data.campaignId },
          data:
            parsed.data.eventType === "BOUNCE"
              ? { bounceCount: { increment: 1 } }
              : { complaintCount: { increment: 1 } },
        }).catch(() => undefined);
      }
    } else if (parsed.data.eventType === "REPLY") {
      await stopFollowUpsOnReplyOrUnsubscribe({
        leadId: lead?.id,
        email,
        reason: "REPLIED",
      });
      if (lead) {
        await prisma.leadActivity.create({
          data: {
            leadId: lead.id,
            type: "EMAIL_REPLIED",
            title: "Client replied to email",
            details: parsed.data.reason || undefined,
          },
        });
      }
    } else if (parsed.data.eventType === "DELIVERED" && parsed.data.campaignId) {
      await prisma.campaign.update({
        where: { id: parsed.data.campaignId },
        data: { deliveredCount: { increment: 1 } },
      }).catch(() => undefined);
    }

    processed++;
  }

  return NextResponse.json({ ok: true, processed });
}
