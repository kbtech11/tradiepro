import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getClientIp, requireAuth, verifyCsrfRequest } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { notifyAdmins } from "@/lib/notifications";
import { syncFollowUpForLeadStatus } from "@/lib/follow-up-triggers";
import { formatZodError } from "@/lib/utils";

const signSchema = z.object({
  decision: z.enum(["ACCEPT", "DECLINE"]),
  signedByName: z.string().optional(),
  signatureType: z.enum(["TYPED", "DRAWN"]).optional(),
  signatureData: z.string().optional(),
  declineReason: z.string().optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAuth(["CLIENT"]);
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const quote = await prisma.quote.findUnique({
    where: { id },
    include: { client: true },
  });
  if (!quote || quote.deletedAt || quote.clientId !== auth.user.clientId) {
    return NextResponse.json({ error: "Quote not found" }, { status: 404 });
  }
  if (quote.status === "ACCEPTED" || quote.status === "DECLINED") {
    return NextResponse.json(
      { error: `Quote has already been ${quote.status.toLowerCase()}.` },
      { status: 400 }
    );
  }

  const body = await req.json();
  const parsed = signSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const ip = await getClientIp();
  const now = new Date();

  if (parsed.data.decision === "ACCEPT") {
    if (!parsed.data.signedByName?.trim()) {
      return NextResponse.json(
        { error: "Signer name is required to accept quote" },
        { status: 400 }
      );
    }

    const updated = await prisma.quote.update({
      where: { id: quote.id },
      data: {
        status: "ACCEPTED",
        acceptedAt: now,
        signedByName: parsed.data.signedByName.trim(),
        signatureType: parsed.data.signatureType || "TYPED",
        signatureData: parsed.data.signatureData || parsed.data.signedByName.trim(),
        signedIp: ip,
        signedAt: now,
      },
    });

    if (quote.leadId) {
      await syncFollowUpForLeadStatus(quote.leadId, "WON").catch(() => undefined);
    }

    await recordAuditLog({
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      action: "QUOTE_ACCEPTED_PORTAL",
      entityType: "Quote",
      entityId: quote.id,
      ipAddress: ip,
      afterData: {
        signedByName: updated.signedByName,
        signatureType: updated.signatureType,
        signedAt: now,
      },
    });

    await notifyAdmins({
      type: "QUOTE_ACCEPTED",
      title: `Quote ${quote.quoteNumber} Accepted!`,
      message: `Signed by ${updated.signedByName} (${quote.client.name}) in Client Portal`,
      linkUrl: "/documents",
      sendEmail: true,
    }).catch(() => undefined);

    return NextResponse.json({ item: updated });
  }

  const updated = await prisma.quote.update({
    where: { id: quote.id },
    data: {
      status: "DECLINED",
      declinedAt: now,
      declineReason: parsed.data.declineReason?.trim() || "Declined by client",
    },
  });

  await recordAuditLog({
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    action: "QUOTE_DECLINED_PORTAL",
    entityType: "Quote",
    entityId: quote.id,
    ipAddress: ip,
    afterData: { declineReason: updated.declineReason },
  });

  return NextResponse.json({ item: updated });
}
