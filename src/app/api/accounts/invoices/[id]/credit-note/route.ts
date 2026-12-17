import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { nextSequenceNumber } from "@/lib/sequences";
import { recordAuditLog } from "@/lib/audit";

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
  const source = await prisma.invoice.findUnique({
    where: { id },
    include: { items: true },
  });
  if (!source || source.deletedAt) {
    return NextResponse.json({ error: "Source invoice not found" }, { status: 404 });
  }

  const creditNote = await prisma.$transaction(async (tx) => {
    const invoiceNumber = await nextSequenceNumber("INVOICE", tx);
    const created = await tx.invoice.create({
      data: {
        invoiceNumber,
        invoiceType: "CREDIT_NOTE",
        clientId: source.clientId,
        jobId: source.jobId,
        relatedInvoiceId: source.id,
        status: "SENT",
        issueDate: new Date(),
        dueDate: new Date(),
        subtotalCents: -Math.abs(source.subtotalCents),
        discountCents: 0,
        taxName: source.taxName,
        taxRatePercent: source.taxRatePercent,
        taxCents: -Math.abs(source.taxCents),
        totalCents: -Math.abs(source.totalCents),
        notes: `Credit note for ${source.invoiceNumber}`,
        createdById: auth.user.id,
        items: {
          create: source.items.map((it, idx) => ({
            sortOrder: idx,
            description: `Credit: ${it.description}`,
            quantity: it.quantity,
            unitPriceCents: -Math.abs(it.unitPriceCents),
            totalCents: -Math.abs(it.totalCents),
            taxable: it.taxable,
          })),
        },
      },
    });

    await recordAuditLog(
      {
        actorUserId: auth.user.id,
        actorEmail: auth.user.email,
        action: "CREDIT_NOTE_CREATED",
        entityType: "Invoice",
        entityId: created.id,
        afterData: { sourceInvoiceId: source.id, invoiceNumber },
      },
      tx
    );

    return created;
  });

  return NextResponse.json({ item: creditNote }, { status: 201 });
}
