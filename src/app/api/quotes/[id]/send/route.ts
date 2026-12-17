import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaffOrAdmin, verifyCsrfRequest } from "@/lib/auth";
import { generateRandomToken, sha256 } from "@/lib/crypto";
import { sendTransactionalEmail } from "@/lib/integrations";
import { getCompanyProfileSetting } from "@/lib/settings";
import { formatCurrency } from "@/lib/timezone";
import { syncFollowUpForLeadStatus } from "@/lib/follow-up-triggers";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const quote = await prisma.quote.findUnique({
    where: { id },
    include: { client: true },
  });
  if (!quote || quote.deletedAt) {
    return NextResponse.json({ error: "Quote not found" }, { status: 404 });
  }
  if (auth.user.role === "STAFF" && quote.createdById !== auth.user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const rawToken = generateRandomToken(24);
  const tokenHash = sha256(rawToken);

  await prisma.quote.update({
    where: { id },
    data: {
      status: quote.status === "DRAFT" ? "SENT" : quote.status,
      sentAt: quote.sentAt ?? new Date(),
      accessTokenHash: tokenHash,
    },
  });

  if (quote.leadId) {
    await prisma.lead.update({
      where: { id: quote.leadId },
      data: { status: "QUOTE_SENT" },
    });
    await syncFollowUpForLeadStatus(quote.leadId, "QUOTE_SENT").catch(() => undefined);
  }

  const appUrl = process.env.APP_URL || "http://localhost:3000";
  const quoteUrl = `${appUrl}/quote/${rawToken}`;
  const company = await getCompanyProfileSetting();

  let emailSent = false;
  if (quote.client.email) {
    const res = await sendTransactionalEmail({
      to: quote.client.email,
      subject: `Quote ${quote.quoteNumber} from ${company.companyName}`,
      html: `<p>Hi ${quote.client.name},</p><p>Please review and sign your quote <strong>${quote.quoteNumber}</strong> for <strong>${formatCurrency(quote.totalCents)}</strong>:</p><p><a href="${quoteUrl}">${quoteUrl}</a></p>`,
    }).catch(() => ({ sent: false }));
    emailSent = res.sent;
  }

  return NextResponse.json({ ok: true, quoteUrl, emailSent });
}
