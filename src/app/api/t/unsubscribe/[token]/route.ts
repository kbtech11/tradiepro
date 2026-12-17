import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { decodeTrackingToken } from "@/lib/email-tracking";
import { stopFollowUpsOnReplyOrUnsubscribe } from "@/lib/follow-up-triggers";

export async function GET(
  _req: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const payload = decodeTrackingToken(decodeURIComponent(token));

  if (!payload) {
    return new NextResponse(
      "<html><body style='font-family:sans-serif;padding:40px'><h2>Invalid unsubscribe link</h2></body></html>",
      { status: 400, headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  }

  const normalized = payload.email.trim().toLowerCase();

  await prisma.suppression.upsert({
    where: { email: normalized },
    update: { reason: "UNSUBSCRIBE", source: payload.kind },
    create: { email: normalized, reason: "UNSUBSCRIBE", source: payload.kind },
  });

  await prisma.contact.updateMany({
    where: { email: normalized },
    data: { unsubscribedAt: new Date() },
  });

  if (payload.recipientId && payload.campaignId) {
    await prisma.campaignRecipient.update({
      where: { id: payload.recipientId },
      data: { status: "UNSUBSCRIBED" },
    }).catch(() => undefined);
    await prisma.campaign.update({
      where: { id: payload.campaignId },
      data: { unsubscribeCount: { increment: 1 } },
    }).catch(() => undefined);
  }

  await prisma.emailEvent.create({
    data: {
      campaignId: payload.campaignId || null,
      recipientId: payload.recipientId || null,
      followUpRunId: payload.followUpRunId || null,
      contactId: payload.contactId || null,
      leadId: payload.leadId || null,
      eventType: "UNSUBSCRIBE",
    },
  });

  await stopFollowUpsOnReplyOrUnsubscribe({
    leadId: payload.leadId,
    email: normalized,
    reason: "UNSUBSCRIBED",
  });

  return new NextResponse(
    `<!doctype html>
<html>
  <head><title>Unsubscribed</title></head>
  <body style="font-family:system-ui,sans-serif;background:#f8fafc;padding:48px;text-align:center;">
    <div style="max-width:460px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:32px;">
      <h1 style="color:#0c203e;font-size:20px;margin:0 0 8px;">You have been unsubscribed</h1>
      <p style="color:#475569;font-size:14px;margin:0;">
        <strong>${normalized}</strong> has been removed from future marketing and automated follow-up emails.
      </p>
    </div>
  </body>
</html>`,
    { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}
