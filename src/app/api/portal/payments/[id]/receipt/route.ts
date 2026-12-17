import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { generatePaymentReceiptPdf } from "@/lib/pdf";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(["ADMIN", "CLIENT"]);
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const payment = await prisma.payment.findUnique({
    where: { id },
    include: { invoice: { select: { clientId: true } } },
  });

  if (!payment) {
    return NextResponse.json({ error: "Receipt not found" }, { status: 404 });
  }
  if (auth.user.role === "CLIENT" && payment.invoice.clientId !== auth.user.clientId) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const pdfBuffer = await generatePaymentReceiptPdf(id);
  return new NextResponse(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${payment.receiptNumber}.pdf"`,
    },
  });
}
