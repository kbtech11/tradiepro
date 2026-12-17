import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { generateRandomToken, sha256 } from "@/lib/crypto";
import { sendTransactionalEmail } from "@/lib/integrations";
import { getCompanyProfileSetting } from "@/lib/settings";
import { formatCurrency } from "@/lib/timezone";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const invoice = await prisma.invoice.findUnique({
    where: { id },
    include: { client: true },
  });
  if (!invoice || invoice.deletedAt) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  const rawToken = generateRandomToken(24);
  await prisma.invoice.update({
    where: { id },
    data: {
      status: invoice.status === "DRAFT" ? "SENT" : invoice.status,
      sentAt: invoice.sentAt ?? new Date(),
      accessTokenHash: sha256(rawToken),
    },
  });

  const company = await getCompanyProfileSetting();
  const appUrl = process.env.APP_URL || "http://localhost:3000";
  const portalUrl = `${appUrl}/portal`;

  let emailSent = false;
  if (invoice.client.email) {
    const res = await sendTransactionalEmail({
      to: invoice.client.email,
      subject: `Invoice ${invoice.invoiceNumber} from ${company.companyName}`,
      html: `<p>Hi ${invoice.client.name},</p><p>Invoice <strong>${invoice.invoiceNumber}</strong> for <strong>${formatCurrency(invoice.totalCents)}</strong> is ready. Due date: ${invoice.dueDate.toISOString().slice(0, 10)}.</p><p><a href="${portalUrl}">View & Pay in Client Portal</a></p>`,
    }).catch(() => ({ sent: false }));
    emailSent = res.sent;
  }

  return NextResponse.json({ ok: true, emailSent });
}
