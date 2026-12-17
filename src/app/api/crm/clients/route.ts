import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  buildClientScopeWhere,
  requireStaffOrAdmin,
  verifyCsrfRequest,
} from "@/lib/auth";
import { formatZodError } from "@/lib/utils";
import { LeadSource } from "@prisma/client";

const clientSchema = z.object({
  name: z.string().min(1, "Client name is required"),
  email: z.string().email().or(z.literal("")).optional().nullable(),
  phone: z.string().optional().nullable(),
  companyName: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  source: z.nativeEnum(LeadSource).default("OTHER"),
  assignedStaffId: z.string().optional().nullable(),
});

export async function GET(req: Request) {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const url = new URL(req.url);
  const search = url.searchParams.get("search")?.trim() || "";
  const page = Math.max(1, Number(url.searchParams.get("page") || "1"));
  const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get("pageSize") || "50")));

  const where = {
    ...buildClientScopeWhere(auth.user),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: "insensitive" as const } },
            { email: { contains: search, mode: "insensitive" as const } },
            { phone: { contains: search, mode: "insensitive" as const } },
            { address: { contains: search, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.client.findMany({
      where,
      include: {
        assignedStaff: { select: { id: true, name: true } },
        _count: { select: { jobs: true, invoices: true, quotes: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.client.count({ where }),
  ]);

  return NextResponse.json({ items, total, page, pageSize });
}

export async function POST(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json();
  const parsed = clientSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const assignedStaffId =
    auth.user.role === "ADMIN"
      ? parsed.data.assignedStaffId || null
      : auth.user.id;

  const created = await prisma.client.create({
    data: {
      name: parsed.data.name.trim(),
      email: parsed.data.email ? parsed.data.email.trim().toLowerCase() : null,
      phone: parsed.data.phone?.trim() || null,
      companyName: parsed.data.companyName?.trim() || null,
      address: parsed.data.address?.trim() || null,
      notes: parsed.data.notes || null,
      source: parsed.data.source,
      assignedStaffId,
      createdById: auth.user.id,
    },
  });

  return NextResponse.json({ item: created }, { status: 201 });
}
