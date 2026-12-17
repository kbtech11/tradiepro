import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  buildClientScopeWhere,
  requireStaffOrAdmin,
  verifyCsrfRequest,
} from "@/lib/auth";
import { formatZodError } from "@/lib/utils";

const updateSchema = z.object({
  name: z.string().min(1).optional(),
  email: z.string().email().or(z.literal("")).optional().nullable(),
  phone: z.string().optional().nullable(),
  companyName: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  assignedStaffId: z.string().optional().nullable(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const client = await prisma.client.findFirst({
    where: { id, ...buildClientScopeWhere(auth.user) },
    include: {
      jobs: { where: { deletedAt: null }, orderBy: { createdAt: "desc" } },
      bookings: { where: { deletedAt: null }, orderBy: { startTime: "desc" } },
      quotes: { where: { deletedAt: null }, orderBy: { createdAt: "desc" } },
      invoices: { where: { deletedAt: null }, orderBy: { createdAt: "desc" } },
    },
  });

  if (!client) {
    return NextResponse.json({ error: "Client not found" }, { status: 404 });
  }
  return NextResponse.json({ item: client });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const count = await prisma.client.count({
    where: { id, ...buildClientScopeWhere(auth.user) },
  });
  if (count === 0) {
    return NextResponse.json({ error: "Client not found" }, { status: 404 });
  }

  const body = await req.json();
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const { email, assignedStaffId, ...rest } = parsed.data;
  const updated = await prisma.client.update({
    where: { id },
    data: {
      ...rest,
      ...(email !== undefined ? { email: email ? email.toLowerCase().trim() : null } : {}),
      ...(auth.user.role === "ADMIN" && assignedStaffId !== undefined
        ? { assignedStaffId }
        : {}),
    },
  });

  return NextResponse.json({ item: updated });
}
