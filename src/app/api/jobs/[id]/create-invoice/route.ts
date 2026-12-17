import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  canUserAccessJob,
  requireStaffOrAdmin,
  verifyCsrfRequest,
} from "@/lib/auth";
import { nextSequenceNumber } from "@/lib/sequences";
import { getLocalizationSettings } from "@/lib/settings";
import { calculateDocumentTotals } from "@/lib/money";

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
  if (!(await canUserAccessJob(auth.user, id))) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const job = await prisma.job.findUnique({
    where: { id },
    include: { serviceType: true, quote: { include: { items: true } } },
  });
  if (!job || job.deletedAt) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const loc = await getLocalizationSettings();
  const items =
    job.quote && job.quote.items.length > 0
      ? job.quote.items.map((it) => ({
          description: it.description,
          quantity: it.quantity,
          unitPriceCents: it.unitPriceCents,
          taxable: it.taxable,
        }))
      : [
          {
            description: `${job.serviceType?.name || "Service Work"} (${job.jobNumber})`,
            quantity: 1,
            unitPriceCents: job.serviceType?.defaultPriceCents ?? 15000,
            taxable: true,
          },
        ];

  const totals = calculateDocumentTotals({
    items,
    discountCents: job.quote?.discountCents ?? 0,
    taxRatePercent: loc.taxRatePercent,
  });

  const invoice = await prisma.$transaction(async (tx) => {
    const invoiceNumber = await nextSequenceNumber("INVOICE", tx);
    const created = await tx.invoice.create({
      data: {
        invoiceNumber,
        invoiceType: "STANDARD",
        clientId: job.clientId,
        jobId: job.id,
        quoteId: job.quoteId,
        status: "DRAFT",
        issueDate: new Date(),
        dueDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
        subtotalCents: totals.subtotalCents,
        discountCents: totals.discountCents,
        taxName: loc.taxName,
        taxRatePercent: loc.taxRatePercent,
        taxCents: totals.taxCents,
        totalCents: totals.totalCents,
        createdById: auth.user.id,
        items: {
          create: totals.lineItems.map((li, idx) => ({
            sortOrder: idx,
            description: li.description,
            quantity: li.quantity,
            unitPriceCents: li.unitPriceCents,
            totalCents: li.totalCents,
            taxable: li.taxable,
          })),
        },
      },
    });

    await tx.job.update({
      where: { id: job.id },
      data: { status: "INVOICED" },
    });
    await tx.jobStatusHistory.create({
      data: {
        jobId: job.id,
        fromStatus: job.status,
        toStatus: "INVOICED",
        changedById: auth.user.id,
        note: `Invoice ${invoiceNumber} created`,
      },
    });

    return created;
  });

  return NextResponse.json({ item: invoice }, { status: 201 });
}
