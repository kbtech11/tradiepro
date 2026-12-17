import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { nextSequenceNumber } from "@/lib/sequences";
import { recordAuditLog } from "@/lib/audit";
import { formatZodError } from "@/lib/utils";
import { PaymentMethod } from "@prisma/client";

const paymentSchema = z.object({
  invoiceId: z.string().min(1),
  amountCents: z.number().int().positive("Amount must be positive"),
  method: z.nativeEnum(PaymentMethod).default("BANK_TRANSFER"),
  reference: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

export async function GET() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const items = await prisma.payment.findMany({
    include: {
      invoice: {
        select: {
          id: true,
          invoiceNumber: true,
          client: { select: { name: true } },
        },
      },
    },
    orderBy: { paidAt: "desc" },
  });

  return NextResponse.json({ items });
}

export async function POST(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json();
  const parsed = paymentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const invoice = await prisma.invoice.findUnique({
    where: { id: parsed.data.invoiceId },
  });
  if (!invoice || invoice.deletedAt) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }

  const result = await prisma.$transaction(async (tx) => {
    const receiptNumber = await nextSequenceNumber("RECEIPT", tx);
    const payment = await tx.payment.create({
      data: {
        receiptNumber,
        invoiceId: invoice.id,
        amountCents: parsed.data.amountCents,
        method: parsed.data.method,
        status: "SUCCEEDED",
        reference: parsed.data.reference || null,
        notes: parsed.data.notes || null,
        recordedById: auth.user.id,
      },
    });

    const newPaid = invoice.amountPaidCents + parsed.data.amountCents;
    const newStatus =
      newPaid >= invoice.totalCents ? "PAID" : "PARTIALLY_PAID";

    await tx.invoice.update({
      where: { id: invoice.id },
      data: {
        amountPaidCents: newPaid,
        status: newStatus,
        ...(newStatus === "PAID" ? { paidAt: new Date() } : {}),
      },
    });

    if (newStatus === "PAID" && invoice.jobId) {
      await tx.job.update({
        where: { id: invoice.jobId },
        data: { status: "PAID" },
      });
    }

    await recordAuditLog(
      {
        actorUserId: auth.user.id,
        actorEmail: auth.user.email,
        action: "PAYMENT_RECORDED",
        entityType: "Payment",
        entityId: payment.id,
        afterData: {
          receiptNumber,
          invoiceId: invoice.id,
          amountCents: parsed.data.amountCents,
          method: parsed.data.method,
        },
      },
      tx
    );

    return payment;
  });

  return NextResponse.json({ item: result }, { status: 201 });
}
