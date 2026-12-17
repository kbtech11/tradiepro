import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaffOrAdmin } from "@/lib/auth";
import { getSignedFileUrl } from "@/lib/storage";

export async function GET() {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const items = await prisma.payItem.findMany({
    where: { staffId: auth.user.id },
    include: {
      payRun: {
        select: {
          id: true,
          payRunNumber: true,
          periodStart: true,
          periodEnd: true,
          paymentDate: true,
          status: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const withUrls = await Promise.all(
    items.map(async (item) => ({
      ...item,
      payslipPdfUrl: `/api/hr/pay-runs/${item.payRunId}/payslip/${item.id}`,
      contractorInvoiceUrl: item.contractorInvoiceFileKey
        ? await getSignedFileUrl(
            item.contractorInvoiceFileKey,
            900,
            item.contractorInvoiceFileName || "invoice.pdf"
          )
        : null,
    }))
  );

  return NextResponse.json({ items: withUrls });
}
