import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { nextSequenceNumber } from "@/lib/sequences";
import { getLocalizationSettings } from "@/lib/settings";
import { calculateDocumentTotals } from "@/lib/money";
import { formatZodError, toCsv } from "@/lib/utils";
import { InvoiceStatus, RecurringInterval } from "@prisma/client";

const createInvoiceSchema = z.object({
  clientId: z.string().min(1, "Client is required"),
  jobId: z.string().optional().nullable(),
  quoteId: z.string().optional().nullable(),
  dueDate: z.string().min(1, "Due date is required"),
  discountCents: z.number().int().min(0).default(0),
  notes: z.string().optional().nullable(),
  isRecurring: z.boolean().default(false),
  recurringInterval: z.nativeEnum(RecurringInterval).optional().nullable(),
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
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const search = url.searchParams.get("search")?.trim() || "";
  const format = url.searchParams.get("format") || "json";

  const where = {
    deletedAt: null,
    ...(status ? { status: status as InvoiceStatus } : {}),
    ...(search
      ? {
          OR: [
            { invoiceNumber: { contains: search, mode: "insensitive" as const } },
            { client: { name: { contains: search, mode: "insensitive" as const } } },
          ],
        }
      : {}),
  };

  const items = await prisma.invoice.findMany({
    where,
    include: {
      client: { select: { id: true, name: true, email: true } },
      job: { select: { id: true, jobNumber: true } },
      items: { orderBy: { sortOrder: "asc" } },
      payments: { orderBy: { paidAt: "desc" } },
    },
    orderBy: { createdAt: "desc" },
  });

  if (format === "csv") {
    const csv = toCsv(
      ["Invoice #", "Type", "Client", "Issue Date", "Due Date", "Total", "Paid", "Status"],
      items.map((i) => [
        i.invoiceNumber,
        i.invoiceType,
        i.client.name,
        i.issueDate.toISOString().slice(0, 10),
        i.dueDate.toISOString().slice(0, 10),
        (i.totalCents / 100).toFixed(2),
        (i.amountPaidCents / 100).toFixed(2),
        i.status,
      ])
    );
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="invoices.csv"',
      },
    });
  }

  return NextResponse.json({ items });
}

export async function POST(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json();
  const parsed = createInvoiceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const loc = await getLocalizationSettings();
  const totals = calculateDocumentTotals({
    items: parsed.data.items,
    discountCents: parsed.data.discountCents,
    taxRatePercent: loc.taxRatePercent,
  });

  const dueDate = new Date(parsed.data.dueDate);
  const nextRecurringDate = parsed.data.isRecurring ? new Date(dueDate) : null;

  const created = await prisma.$transaction(async (tx) => {
    const invoiceNumber = await nextSequenceNumber("INVOICE", tx);
    return tx.invoice.create({
      data: {
        invoiceNumber,
        invoiceType: "STANDARD",
        clientId: parsed.data.clientId,
        jobId: parsed.data.jobId || null,
        quoteId: parsed.data.quoteId || null,
        status: "DRAFT",
        issueDate: new Date(),
        dueDate,
        subtotalCents: totals.subtotalCents,
        discountCents: totals.discountCents,
        taxName: loc.taxName,
        taxRatePercent: loc.taxRatePercent,
        taxCents: totals.taxCents,
        totalCents: totals.totalCents,
        notes: parsed.data.notes || null,
        isRecurring: parsed.data.isRecurring,
        recurringInterval: parsed.data.recurringInterval || null,
        nextRecurringDate,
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

  return NextResponse.json({ item: created }, { status: 201 });
}
