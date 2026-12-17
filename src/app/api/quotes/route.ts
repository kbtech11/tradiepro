import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireStaffOrAdmin, verifyCsrfRequest } from "@/lib/auth";
import { nextSequenceNumber } from "@/lib/sequences";
import { getLocalizationSettings } from "@/lib/settings";
import { calculateDocumentTotals } from "@/lib/money";
import { formatZodError } from "@/lib/utils";

const quoteSchema = z.object({
  clientId: z.string().min(1, "Client is required"),
  leadId: z.string().optional().nullable(),
  title: z.string().min(1, "Quote title is required"),
  description: z.string().optional().nullable(),
  discountCents: z.number().int().min(0).default(0),
  depositPercent: z.number().min(0).max(100).default(0),
  validUntil: z.string().optional().nullable(),
  termsHtml: z.string().optional().nullable(),
  bodyHtml: z.string().optional().nullable(),
  items: z
    .array(
      z.object({
        description: z.string().min(1),
        quantity: z.number().positive(),
        unitPriceCents: z.number().int().min(0),
        taxable: z.boolean().default(true),
      })
    )
    .min(1, "At least one line item is required"),
});

export async function GET(req: Request) {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const url = new URL(req.url);
  const status = url.searchParams.get("status");

  const items = await prisma.quote.findMany({
    where: {
      deletedAt: null,
      ...(status ? { status: status as never } : {}),
      ...(auth.user.role === "STAFF" ? { createdById: auth.user.id } : {}),
    },
    include: {
      client: { select: { id: true, name: true, email: true } },
      items: { orderBy: { sortOrder: "asc" } },
      job: { select: { id: true, jobNumber: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({ items });
}

export async function POST(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json();
  const parsed = quoteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const loc = await getLocalizationSettings();
  const totals = calculateDocumentTotals({
    items: parsed.data.items,
    discountCents: parsed.data.discountCents,
    taxRatePercent: loc.taxRatePercent,
  });
  const depositCents = Math.round(
    (totals.totalCents * parsed.data.depositPercent) / 100
  );

  const quote = await prisma.$transaction(async (tx) => {
    const quoteNumber = await nextSequenceNumber("QUOTE", tx);
    return tx.quote.create({
      data: {
        quoteNumber,
        clientId: parsed.data.clientId,
        leadId: parsed.data.leadId || null,
        title: parsed.data.title,
        description: parsed.data.description || null,
        status: "DRAFT",
        subtotalCents: totals.subtotalCents,
        discountCents: totals.discountCents,
        taxName: loc.taxName,
        taxRatePercent: loc.taxRatePercent,
        taxCents: totals.taxCents,
        totalCents: totals.totalCents,
        depositPercent: parsed.data.depositPercent,
        depositCents,
        validUntil: parsed.data.validUntil ? new Date(parsed.data.validUntil) : null,
        termsHtml: parsed.data.termsHtml || null,
        bodyHtml: parsed.data.bodyHtml || null,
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
      include: { items: true, client: true },
    });
  });

  return NextResponse.json({ item: quote }, { status: 201 });
}
