import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { sha256 } from "@/lib/crypto";
import { getClientIp } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { notifyAdmins } from "@/lib/notifications";
import { syncFollowUpForLeadStatus } from "@/lib/follow-up-triggers";
import { formatZodError } from "@/lib/utils";

export async function GET(
  _req: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const quote = await prisma.quote.findUnique({
    where: { accessTokenHash: sha256(token) },
    include: {
      client: { select: { name: true, email: true, address: true } },
      items: { orderBy: { sortOrder: "asc" } },
      letterhead: true,
    },
  });

  if (!quote || quote.deletedAt) {
    return NextResponse.json({ error: "Quote not found" }, { status: 404 });
  }

  if (quote.status === "SENT") {
    await prisma.quote.update({
      where: { id: quote.id },
      data: { status: "VIEWED", viewedAt: quote.viewedAt ?? new Date() },
    });
  }

  return NextResponse.json({ item: quote });
}

const signSchema = z.object({
  decision: z.enum(["ACCEPT", "DECLINE"]),
  signedByName: z.string().optional(),
  signatureType: z.enum(["TYPED", "DRAWN"]).optional(),
  signatureData: z.string().optional(),
  declineReason: z.string().optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const quote = await prisma.quote.findUnique({
    where: { accessTokenHash: sha256(token) },
    include: { client: true },
  });

  if (!quote || quote.deletedAt) {
    return NextResponse.json({ error: "Quote not found" }, { status: 404 });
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
      actorEmail: quote.client.email || parsed.data.signedByName,
      action: "QUOTE_ACCEPTED_ESIGN",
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
      message: `Signed by ${updated.signedByName} (${quote.client.name})`,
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
      declineReason: parsed.data.declineReason || "Declined by client",
    },
  });

  await recordAuditLog({
    actorEmail: quote.client.email || "client",
    action: "QUOTE_DECLINED",
    entityType: "Quote",
    entityId: quote.id,
    ipAddress: ip,
    afterData: { declineReason: updated.declineReason },
  });

  return NextResponse.json({ item: updated });
}
