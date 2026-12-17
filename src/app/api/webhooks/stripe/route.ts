import { NextResponse } from "next/server";
import Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { getDecryptedIntegration, type StripeConfig } from "@/lib/integrations";
import { nextSequenceNumber } from "@/lib/sequences";
import { notifyAdmins } from "@/lib/notifications";
import { recordAuditLog } from "@/lib/audit";

export async function POST(req: Request) {
  const stripeCfg = await getDecryptedIntegration<StripeConfig>("STRIPE");
  if (!stripeCfg?.config.secretKey || !stripeCfg?.config.webhookSecret) {
    return NextResponse.json(
      { error: "Not connected, configure in Admin > Integrations" },
      { status: 503 }
    );
  }

  const sig = req.headers.get("stripe-signature") || "";
  const rawBody = await req.text();
  const stripe = new Stripe(stripeCfg.config.secretKey);

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(
      rawBody,
      sig,
      stripeCfg.config.webhookSecret
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid Stripe signature" },
      { status: 400 }
    );
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const invoiceId = session.metadata?.invoiceId;
    const amountTotal = session.amount_total ?? 0;

    if (invoiceId && amountTotal > 0) {
      const existingPayment = await prisma.payment.findUnique({
        where: { stripeCheckoutSessionId: session.id },
      });
      if (!existingPayment) {
        const invoice = await prisma.invoice.findUnique({
          where: { id: invoiceId },
        });
        if (invoice) {
          await prisma.$transaction(async (tx) => {
            const receiptNumber = await nextSequenceNumber("RECEIPT", tx);
            await tx.payment.create({
              data: {
                receiptNumber,
                invoiceId: invoice.id,
                amountCents: amountTotal,
                method: "STRIPE_CARD",
                status: "SUCCEEDED",
                stripeCheckoutSessionId: session.id,
                stripePaymentIntentId:
                  typeof session.payment_intent === "string"
                    ? session.payment_intent
                    : null,
                reference: session.id,
              },
            });

            const newPaid = invoice.amountPaidCents + amountTotal;
            const newStatus = newPaid >= invoice.totalCents ? "PAID" : "PARTIALLY_PAID";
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
                actorEmail: "stripe-webhook",
                action: "STRIPE_PAYMENT_RECONCILED",
                entityType: "Invoice",
                entityId: invoice.id,
                afterData: { amountTotal, sessionId: session.id },
              },
              tx
            );
          });

          await notifyAdmins({
            type: "PAYMENT_RECEIVED",
            title: `Online Payment Received (${invoice.invoiceNumber})`,
            message: `Stripe card payment of $${(amountTotal / 100).toFixed(2)} reconciled.`,
            linkUrl: "/accounts",
            sendEmail: true,
          }).catch(() => undefined);
        }
      }
    }
  }

  return NextResponse.json({ received: true });
}
