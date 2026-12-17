import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaffOrAdmin } from "@/lib/auth";
import { generatePayslipPdf } from "@/lib/pdf";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string; itemId: string }> }
) {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { id, itemId } = await context.params;
  const item = await prisma.payItem.findUnique({
    where: { id: itemId, payRunId: id },
  });
  if (!item) {
    return NextResponse.json({ error: "Payslip not found" }, { status: 404 });
  }

  // Staff can ONLY download their own payslip
  if (auth.user.role === "STAFF" && item.staffId !== auth.user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const pdfBuffer = await generatePayslipPdf(item.id);
  return new NextResponse(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="payslip-${item.id}.pdf"`,
    },
  });
}
