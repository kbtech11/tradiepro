import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireStaffOrAdmin, verifyCsrfRequest } from "@/lib/auth";
import { getMileageRateCents } from "@/lib/settings";
import { formatZodError } from "@/lib/utils";

const mileageSchema = z.object({
  jobId: z.string().optional().nullable(),
  entryDate: z.string().min(1),
  fromAddress: z.string().min(1, "Start address is required"),
  toAddress: z.string().min(1, "Destination address is required"),
  distanceKm: z.number().positive("Distance (km) must be positive"),
  notes: z.string().optional().nullable(),
});

export async function GET() {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const items = await prisma.mileageEntry.findMany({
    where: {
      deletedAt: null,
      ...(auth.user.role === "STAFF" ? { staffId: auth.user.id } : {}),
    },
    include: {
      staff: { select: { id: true, name: true } },
      job: { select: { id: true, jobNumber: true } },
    },
    orderBy: { entryDate: "desc" },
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
  const parsed = mileageSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const rateCentsPerKm = await getMileageRateCents();
  const totalCents = Math.round(parsed.data.distanceKm * rateCentsPerKm);

  const created = await prisma.mileageEntry.create({
    data: {
      staffId: auth.user.id,
      jobId: parsed.data.jobId || null,
      entryDate: new Date(parsed.data.entryDate),
      fromAddress: parsed.data.fromAddress,
      toAddress: parsed.data.toAddress,
      distanceKm: parsed.data.distanceKm,
      rateCentsPerKm,
      totalCents,
      notes: parsed.data.notes || null,
      status: auth.user.role === "ADMIN" ? "APPROVED" : "PENDING",
      approvedById: auth.user.role === "ADMIN" ? auth.user.id : null,
      approvedAt: auth.user.role === "ADMIN" ? new Date() : null,
    },
  });

  return NextResponse.json({ item: created }, { status: 201 });
}

export async function PATCH(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const body = (await req.json()) as { id: string; status: "APPROVED" | "REJECTED" };
  const updated = await prisma.mileageEntry.update({
    where: { id: body.id },
    data: {
      status: body.status,
      approvedById: auth.user.id,
      approvedAt: new Date(),
    },
  });
  return NextResponse.json({ item: updated });
}
