import { NextResponse } from "next/server";
import { z } from "zod";
import Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { requireAuth, verifyCsrfRequest } from "@/lib/auth";
import {
  getDecryptedIntegration,
  NOT_CONNECTED_MESSAGE,
  type StripeConfig,
} from "@/lib/integrations";
import { getLocalizationSettings } from "@/lib/settings";
import { formatZodError } from "@/lib/utils";

const schema = z.object({
  invoiceId: z.string().min(1),
});

export async function POST(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAuth(["ADMIN", "CLIENT"]);
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const invoice = await prisma.invoice.findUnique({
    where: { id: parsed.data.invoiceId },
    include: { client: true },
  });
  if (!invoice || invoice.deletedAt) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }
  if (auth.user.role === "CLIENT" && invoice.clientId !== auth.user.clientId) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const amountDue = invoice.totalCents - invoice.amountPaidCents;
  if (amountDue <= 0) {
    return NextResponse.json({ error: "Invoice is already paid" }, { status: 400 });
  }

  const stripeCfg = await getDecryptedIntegration<StripeConfig>("STRIPE");
  if (!stripeCfg?.config.secretKey) {
    return NextResponse.json(
      { error: `Stripe: ${NOT_CONNECTED_MESSAGE}` },
      { status: 503 }
    );
  }

  const stripe = new Stripe(stripeCfg.config.secretKey);
  const loc = await getLocalizationSettings();
  const appUrl = process.env.APP_URL || "http://localhost:3000";

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer_email: invoice.client.email || undefined,
    line_items: [
      {
        price_data: {
          currency: loc.currency.toLowerCase(),
          product_data: {
            name: `Invoice ${invoice.invoiceNumber}`,
          },
          unit_amount: amountDue,
        },
        quantity: 1,
      },
    ],
    metadata: {
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
    },
    success_url: `${appUrl}/${auth.user.role === "CLIENT" ? "portal" : "accounts"}?paid=${invoice.invoiceNumber}`,
    cancel_url: `${appUrl}/${auth.user.role === "CLIENT" ? "portal" : "accounts"}?cancelled=1`,
  });

  return NextResponse.json({ url: session.url, sessionId: session.id });
}
