import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { decodeTrackingToken } from "@/lib/email-tracking";

export async function GET(
  req: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const url = new URL(req.url);
  const target = url.searchParams.get("url") || "";

  let safeRedirect = "/";
  try {
    const parsed = new URL(target);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      safeRedirect = parsed.toString();
    }
  } catch {
    safeRedirect = "/";
  }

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
          eventType: "CLICK",
          linkUrl: safeRedirect,
        },
      });

      if (payload.recipientId && payload.campaignId) {
        const rec = await prisma.campaignRecipient.findUnique({
          where: { id: payload.recipientId },
          select: { clickedAt: true },
        });
        if (rec && !rec.clickedAt) {
          await prisma.$transaction([
            prisma.campaignRecipient.update({
              where: { id: payload.recipientId },
              data: { clickedAt: new Date() },
            }),
            prisma.campaign.update({
              where: { id: payload.campaignId },
              data: { clickCount: { increment: 1 } },
            }),
          ]);
        }
      }

      if (payload.leadId) {
        await prisma.leadActivity.create({
          data: {
            leadId: payload.leadId,
            type: "EMAIL_CLICKED",
            title: "Email link clicked",
            details: safeRedirect,
          },
        });
      }
    } catch {
      // Do not block redirect
    }
  }

  return NextResponse.redirect(safeRedirect);
}
