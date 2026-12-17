import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { toCsv } from "@/lib/utils";

export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const url = new URL(req.url);
  const from = url.searchParams.get("from")
    ? new Date(url.searchParams.get("from")!)
    : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const to = url.searchParams.get("to")
    ? new Date(url.searchParams.get("to")!)
    : new Date();
  const format = url.searchParams.get("format") || "json";

  const [invoices, payments, expenses, mileage, payRuns] = await Promise.all([
    prisma.invoice.findMany({
      where: {
        deletedAt: null,
        issueDate: { gte: from, lte: to },
      },
      include: { job: { select: { id: true, jobNumber: true, title: true } } },
    }),
    prisma.payment.findMany({
      where: { status: { in: ["SUCCEEDED", "PARTIALLY_REFUNDED"] }, paidAt: { gte: from, lte: to } },
    }),
    prisma.expense.findMany({
      where: { deletedAt: null, status: "APPROVED", expenseDate: { gte: from, lte: to } },
    }),
    prisma.mileageEntry.findMany({
      where: { deletedAt: null, status: "APPROVED", entryDate: { gte: from, lte: to } },
    }),
    prisma.payRun.findMany({
      where: { periodEnd: { gte: from, lte: to }, status: { in: ["APPROVED", "PAID"] } },
    }),
  ]);

  const allUnpaid = await prisma.invoice.findMany({
    where: {
      deletedAt: null,
      invoiceType: { not: "CREDIT_NOTE" },
      status: { in: ["SENT", "VIEWED", "PARTIALLY_PAID", "OVERDUE"] },
    },
  });

  const now = Date.now();
  const aging = { current: 0, days1to30: 0, days31to60: 0, days60Plus: 0 };
  for (const inv of allUnpaid) {
    const balance = Math.max(0, inv.totalCents - inv.amountPaidCents);
    const daysPast = Math.floor((now - inv.dueDate.getTime()) / (24 * 60 * 60 * 1000));
    if (daysPast <= 0) aging.current += balance;
    else if (daysPast <= 30) aging.days1to30 += balance;
    else if (daysPast <= 60) aging.days31to60 += balance;
    else aging.days60Plus += balance;
  }

  const totalInvoicedCents = invoices.reduce((s, i) => s + i.totalCents, 0);
  const totalTaxCollectedCents = invoices.reduce((s, i) => s + i.taxCents, 0);
  const totalPaymentsReceivedCents = payments.reduce(
    (s, p) => s + (p.amountCents - p.refundedCents),
    0
  );
  const totalExpensesCents = expenses.reduce((s, e) => s + e.amountCents, 0);
  const totalExpenseTaxCents = expenses.reduce((s, e) => s + e.taxCents, 0);
  const totalMileageCents = mileage.reduce((s, m) => s + m.totalCents, 0);
  const totalStaffCostCents = payRuns.reduce((s, p) => s + p.totalCents, 0);

  const expensesByCategory: Record<string, number> = {};
  for (const e of expenses) {
    expensesByCategory[e.category] = (expensesByCategory[e.category] || 0) + e.amountCents;
  }

  // Profit by job
  const jobMap: Record<
    string,
    { jobNumber: string; title: string; revenueCents: number; expenseCents: number }
  > = {};
  for (const inv of invoices) {
    if (!inv.job) continue;
    if (!jobMap[inv.job.id]) {
      jobMap[inv.job.id] = {
        jobNumber: inv.job.jobNumber,
        title: inv.job.title,
        revenueCents: 0,
        expenseCents: 0,
      };
    }
    jobMap[inv.job.id].revenueCents += inv.totalCents;
  }
  for (const exp of expenses) {
    if (!exp.jobId) continue;
    if (!jobMap[exp.jobId]) {
      jobMap[exp.jobId] = {
        jobNumber: exp.jobId,
        title: "Job",
        revenueCents: 0,
        expenseCents: 0,
      };
    }
    jobMap[exp.jobId].expenseCents += exp.amountCents;
  }

  const profitByJob = Object.values(jobMap).map((j) => ({
    ...j,
    profitCents: j.revenueCents - j.expenseCents,
  }));

  if (format === "csv") {
    const csv = toCsv(
      ["Metric", "Amount"],
      [
        ["Total Invoiced", (totalInvoicedCents / 100).toFixed(2)],
        ["Payments Received", (totalPaymentsReceivedCents / 100).toFixed(2)],
        ["Tax Collected", (totalTaxCollectedCents / 100).toFixed(2)],
        ["Approved Expenses", (totalExpensesCents / 100).toFixed(2)],
        ["Expense Tax Credits", (totalExpenseTaxCents / 100).toFixed(2)],
        ["Mileage Claims", (totalMileageCents / 100).toFixed(2)],
        ["Staff Cost", (totalStaffCostCents / 100).toFixed(2)],
        [
          "Net Profit",
          (
            (totalInvoicedCents -
              totalExpensesCents -
              totalMileageCents -
              totalStaffCostCents) /
            100
          ).toFixed(2),
        ],
      ]
    );
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="financial-report.csv"',
      },
    });
  }

  return NextResponse.json({
    summary: {
      totalInvoicedCents,
      totalPaymentsReceivedCents,
      totalTaxCollectedCents,
      totalExpensesCents,
      totalExpenseTaxCents,
      totalMileageCents,
      totalStaffCostCents,
      netProfitCents:
        totalInvoicedCents -
        totalExpensesCents -
        totalMileageCents -
        totalStaffCostCents,
    },
    aging,
    expensesByCategory,
    profitByJob,
  });
}
