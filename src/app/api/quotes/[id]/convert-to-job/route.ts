import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireStaffOrAdmin, verifyCsrfRequest } from "@/lib/auth";
import { nextSequenceNumber } from "@/lib/sequences";
import { recordAuditLog } from "@/lib/audit";
import { calculateDocumentTotals } from "@/lib/money";

const schema = z.object({
  createDepositInvoice: z.boolean().default(false),
  assignedStaffIds: z.array(z.string()).default([]),
});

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
  const body = await req.json().catch(() => ({}));
  const parsed = schema.safeParse(body);
  const opts = parsed.success
    ? parsed.data
    : { createDepositInvoice: false, assignedStaffIds: [] };

  const quote = await prisma.quote.findUnique({
    where: { id },
    include: { client: true, items: true, job: true },
  });
  if (!quote || quote.deletedAt) {
    return NextResponse.json({ error: "Quote not found" }, { status: 404 });
  }
  if (quote.job) {
    return NextResponse.json({ item: quote.job, alreadyConverted: true });
  }

  const result = await prisma.$transaction(async (tx) => {
    const jobNumber = await nextSequenceNumber("JOB", tx);
    const job = await tx.job.create({
      data: {
        jobNumber,
        clientId: quote.clientId,
        quoteId: quote.id,
        leadId: quote.leadId,
        title: quote.title,
        description: quote.description,
        siteAddress: quote.client.address || "Client Address TBD",
        status: "SCHEDULED",
        priority: "MEDIUM",
        createdById: auth.user.id,
        assignments: {
          create: opts.assignedStaffIds.map((staffId) => ({
            staffId,
            assignedById: auth.user.id,
          })),
        },
        statusHistory: {
          create: {
            fromStatus: null,
            toStatus: "SCHEDULED",
            changedById: auth.user.id,
            note: `Converted from accepted quote ${quote.quoteNumber}`,
          },
        },
      },
    });

    let depositInvoice = null;
    if (opts.createDepositInvoice && quote.depositCents > 0) {
      const invoiceNumber = await nextSequenceNumber("INVOICE", tx);
      const totals = calculateDocumentTotals({
        items: [
          {
            description: `Deposit (${quote.depositPercent}%) for Quote ${quote.quoteNumber}`,
            quantity: 1,
            unitPriceCents: quote.depositCents,
            taxable: false,
          },
        ],
        taxRatePercent: 0,
      });

      depositInvoice = await tx.invoice.create({
        data: {
          invoiceNumber,
          invoiceType: "DEPOSIT",
          clientId: quote.clientId,
          jobId: job.id,
          quoteId: quote.id,
          status: "DRAFT",
          dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          subtotalCents: totals.subtotalCents,
          taxName: quote.taxName,
          taxRatePercent: 0,
          taxCents: 0,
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
    }

    await recordAuditLog(
      {
        actorUserId: auth.user.id,
        actorEmail: auth.user.email,
        action: "QUOTE_CONVERTED_TO_JOB",
        entityType: "Quote",
        entityId: quote.id,
        afterData: { jobId: job.id, jobNumber },
      },
      tx
    );

    return { job, depositInvoice };
  });

  return NextResponse.json(result, { status: 201 });
}
