import { NextResponse } from "next/server";
import { z } from "zod";
import Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { getDecryptedIntegration, type StripeConfig } from "@/lib/integrations";
import { recordAuditLog } from "@/lib/audit";
import { formatZodError } from "@/lib/utils";

const refundSchema = z.object({
  amountCents: z.number().int().positive(),
  reason: z.string().optional(),
});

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
  const payment = await prisma.payment.findUnique({
    where: { id },
    include: { invoice: true },
  });
  if (!payment) {
    return NextResponse.json({ error: "Payment not found" }, { status: 404 });
  }

  const body = await req.json();
  const parsed = refundSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const remaining = payment.amountCents - payment.refundedCents;
  if (parsed.data.amountCents > remaining) {
    return NextResponse.json(
      { error: "Refund exceeds remaining paid amount" },
      { status: 400 }
    );
  }

  if (payment.method === "STRIPE_CARD" && payment.stripePaymentIntentId) {
    const stripeCfg = await getDecryptedIntegration<StripeConfig>("STRIPE");
    if (stripeCfg?.config.secretKey) {
      const stripe = new Stripe(stripeCfg.config.secretKey);
      await stripe.refunds.create({
        payment_intent: payment.stripePaymentIntentId,
        amount: parsed.data.amountCents,
      });
    }
  }

  const nextRefunded = payment.refundedCents + parsed.data.amountCents;
  const isFull = nextRefunded >= payment.amountCents;

  await prisma.$transaction(async (tx) => {
    await tx.payment.update({
      where: { id },
      data: {
        refundedCents: nextRefunded,
        status: isFull ? "REFUNDED" : "PARTIALLY_REFUNDED",
      },
    });

    const newPaid = Math.max(
      0,
      payment.invoice.amountPaidCents - parsed.data.amountCents
    );
    await tx.invoice.update({
      where: { id: payment.invoiceId },
      data: {
        amountPaidCents: newPaid,
        status:
          newPaid === 0
            ? "SENT"
            : newPaid < payment.invoice.totalCents
            ? "PARTIALLY_PAID"
            : "PAID",
      },
    });

    await recordAuditLog(
      {
        actorUserId: auth.user.id,
        actorEmail: auth.user.email,
        action: "PAYMENT_REFUNDED",
        entityType: "Payment",
        entityId: id,
        afterData: {
          refundedCents: parsed.data.amountCents,
          reason: parsed.data.reason,
        },
      },
      tx
    );
  });

  return NextResponse.json({ ok: true });
}
