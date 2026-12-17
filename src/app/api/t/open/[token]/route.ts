import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { decodeTrackingToken } from "@/lib/email-tracking";

const TRANSPARENT_GIF = Buffer.from(
  "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
  "base64"
);

export async function GET(
  _req: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const payload = decodeTrackingToken(decodeURIComponent(token));

  if (payload) {
    try {
      await prisma.emailEvent.create({
        data: {
          campaignId: payload.campaignId || null,
          recipientId: payload.recipientId || null,
          followUpRunId: payload.followUpRunId || null,
          contactId: payload.contactId || null,
          leadId: payload.leadId || null,
          eventType: "OPEN",
        },
      });

      if (payload.recipientId && payload.campaignId) {
        const rec = await prisma.campaignRecipient.findUnique({
          where: { id: payload.recipientId },
          select: { openedAt: true },
        });
        if (rec && !rec.openedAt) {
          await prisma.$transaction([
            prisma.campaignRecipient.update({
              where: { id: payload.recipientId },
              data: { openedAt: new Date() },
            }),
            prisma.campaign.update({
              where: { id: payload.campaignId },
              data: { openCount: { increment: 1 } },
            }),
          ]);
        }
      }

      if (payload.leadId) {
        await prisma.leadActivity.create({
          data: {
            leadId: payload.leadId,
            type: "EMAIL_OPENED",
            title: "Email opened by contact",
          },
        });
      }
    } catch {
      // Never fail pixel response
    }
  }

  return new NextResponse(TRANSPARENT_GIF, {
    status: 200,
    headers: {
      "Content-Type": "image/gif",
      "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
    },
  });
}
