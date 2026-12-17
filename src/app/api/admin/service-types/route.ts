import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireStaffOrAdmin, verifyCsrfRequest } from "@/lib/auth";
import { formatZodError } from "@/lib/utils";

const serviceTypeSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1, "Service name is required"),
  description: z.string().optional().nullable(),
  defaultDurationMinutes: z.number().int().min(15).max(1440).default(60),
  defaultPriceCents: z.number().int().min(0).default(0),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().default(0),
});

export async function GET() {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const items = await prisma.serviceType.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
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
  const parsed = serviceTypeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const created = await prisma.serviceType.create({
    data: {
      name: parsed.data.name.trim(),
      description: parsed.data.description ?? null,
      defaultDurationMinutes: parsed.data.defaultDurationMinutes,
      defaultPriceCents: parsed.data.defaultPriceCents,
      isActive: parsed.data.isActive,
      sortOrder: parsed.data.sortOrder,
    },
  });

  return NextResponse.json({ item: created }, { status: 201 });
}

export async function PUT(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json();
  const parsed = serviceTypeSchema.safeParse(body);
  if (!parsed.success || !parsed.data.id) {
    return NextResponse.json(
      { error: "Valid service type ID and fields required" },
      { status: 400 }
    );
  }

  const updated = await prisma.serviceType.update({
    where: { id: parsed.data.id },
    data: {
      name: parsed.data.name.trim(),
      description: parsed.data.description ?? null,
      defaultDurationMinutes: parsed.data.defaultDurationMinutes,
      defaultPriceCents: parsed.data.defaultPriceCents,
      isActive: parsed.data.isActive,
      sortOrder: parsed.data.sortOrder,
    },
  });

  return NextResponse.json({ item: updated });
}
