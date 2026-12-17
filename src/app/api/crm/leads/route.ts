import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  buildLeadScopeWhere,
  requireStaffOrAdmin,
  verifyCsrfRequest,
} from "@/lib/auth";
import { createIngestedLead } from "@/lib/lead-ingest";
import { formatZodError, toCsv } from "@/lib/utils";
import { LeadSource, LeadStatus } from "@prisma/client";

const createLeadSchema = z.object({
  name: z.string().min(1, "Lead name is required"),
  phone: z.string().optional().nullable(),
  email: z.string().email("Invalid email").or(z.literal("")).optional().nullable(),
  address: z.string().optional().nullable(),
  serviceTypeId: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  status: z.nativeEnum(LeadStatus).default("NEW"),
  source: z.nativeEnum(LeadSource).default("OTHER"),
  utmSource: z.string().optional().nullable(),
  utmMedium: z.string().optional().nullable(),
  utmCampaign: z.string().optional().nullable(),
  utmContent: z.string().optional().nullable(),
  utmTerm: z.string().optional().nullable(),
  gclid: z.string().optional().nullable(),
  fbclid: z.string().optional().nullable(),
  assignedStaffId: z.string().optional().nullable(),
  tags: z.array(z.string()).default([]),
  estimatedValueCents: z.number().int().min(0).default(0),
  nextFollowUpAt: z.string().optional().nullable(),
});

export async function GET(req: Request) {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const url = new URL(req.url);
  const status = url.searchParams.get("status")?.trim() || "";
  const source = url.searchParams.get("source")?.trim() || "";
  const assignedStaffId = url.searchParams.get("assignedStaffId")?.trim() || "";
  const search = url.searchParams.get("search")?.trim() || "";
  const format = url.searchParams.get("format") || "json";
  const page = Math.max(1, Number(url.searchParams.get("page") || "1"));
  const pageSize = Math.min(200, Math.max(1, Number(url.searchParams.get("pageSize") || "50")));

  const where = {
    ...buildLeadScopeWhere(auth.user),
    ...(status ? { status: status as LeadStatus } : {}),
    ...(source ? { source: source as LeadSource } : {}),
    ...(auth.user.role === "ADMIN" && assignedStaffId ? { assignedStaffId } : {}),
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

  if (format === "csv") {
    const all = await prisma.lead.findMany({
      where,
      include: {
        serviceType: { select: { name: true } },
        assignedStaff: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    const csv = toCsv(
      ["Name", "Phone", "Email", "Address", "Service", "Status", "Source", "Assigned To", "Created"],
      all.map((l) => [
        l.name,
        l.phone,
        l.email,
        l.address,
        l.serviceType?.name,
        l.status,
        l.source,
        l.assignedStaff?.name,
        l.createdAt.toISOString(),
      ])
    );
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="leads-export.csv"',
      },
    });
  }

  const [items, total] = await Promise.all([
    prisma.lead.findMany({
      where,
      include: {
        serviceType: { select: { id: true, name: true, defaultDurationMinutes: true } },
        assignedStaff: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.lead.count({ where }),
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
  const parsed = createLeadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  // Staff can only assign to themselves
  const assignedStaffId =
    auth.user.role === "ADMIN"
      ? parsed.data.assignedStaffId || null
      : auth.user.id;

  const lead = await createIngestedLead({
    ...parsed.data,
    email: parsed.data.email || null,
    assignedStaffId,
    createdById: auth.user.id,
    nextFollowUpAt: parsed.data.nextFollowUpAt
      ? new Date(parsed.data.nextFollowUpAt)
      : null,
  });

  return NextResponse.json({ item: lead }, { status: 201 });
}
