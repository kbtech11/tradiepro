import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { toCsv } from "@/lib/utils";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const payRun = await prisma.payRun.findUnique({
    where: { id },
    include: {
      items: {
        include: {
          staff: { select: { name: true, email: true, staffProfile: true } },
        },
      },
    },
  });
  if (!payRun) {
    return NextResponse.json({ error: "Pay run not found" }, { status: 404 });
  }

  const csv = toCsv(
    [
      "PayRun",
      "Staff",
      "Email",
      "Type",
      "Hours",
      "Jobs",
      "Base",
      "Bonus",
      "Reimbursement",
      "Deduction",
      "Total",
      "Status",
      "Method",
      "Reference",
    ],
    payRun.items.map((i) => [
      payRun.payRunNumber,
      i.staff.name,
      i.staff.email,
      i.staff.staffProfile?.staffType || "EMPLOYEE",
      i.hoursWorked.toFixed(2),
      i.jobsCompleted,
      (i.baseCents / 100).toFixed(2),
      (i.bonusCents / 100).toFixed(2),
      (i.reimbursementCents / 100).toFixed(2),
      (i.deductionCents / 100).toFixed(2),
      (i.totalCents / 100).toFixed(2),
      i.status,
      i.paymentMethod || "",
      i.paymentReference || "",
    ])
  );

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${payRun.payRunNumber}.csv"`,
    },
  });
}
