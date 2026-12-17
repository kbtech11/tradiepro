import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireStaffOrAdmin, verifyCsrfRequest } from "@/lib/auth";
import { parseAndValidateLeadCsv } from "@/lib/csv-import";
import { createIngestedLead } from "@/lib/lead-ingest";
import { formatZodError } from "@/lib/utils";
import { LeadSource } from "@prisma/client";

const importSchema = z.object({
  csvText: z.string().min(1, "CSV content is required"),
  mapping: z
    .record(z.string())
    .default({
      name: "name",
      email: "email",
      phone: "phone",
      address: "address",
      description: "description",
      source: "source",
    }),
  defaultSource: z.nativeEnum(LeadSource).default("OTHER"),
});

export async function POST(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json();
  const parsed = importSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const { validRows, errors } = parseAndValidateLeadCsv(
    parsed.data.csvText,
    parsed.data.mapping
  );

  let created = 0;
  let merged = 0;

  for (const row of validRows) {
    // Check duplicate by email
    const existing = row.email
      ? await prisma.lead.findFirst({
          where: { email: row.email, deletedAt: null },
        })
      : null;

    if (existing) {
      await prisma.lead.update({
        where: { id: existing.id },
        data: {
          phone: existing.phone || row.phone || null,
          address: existing.address || row.address || null,
          description: existing.description || row.description || null,
        },
      });
      merged++;
      continue;
    }

    const src =
      row.source && Object.values(LeadSource).includes(row.source.toUpperCase() as LeadSource)
        ? (row.source.toUpperCase() as LeadSource)
        : parsed.data.defaultSource;

    await createIngestedLead({
      name: row.name,
      email: row.email,
      phone: row.phone,
      address: row.address,
      description: row.description,
      source: src,
      assignedStaffId: auth.user.role === "STAFF" ? auth.user.id : null,
      createdById: auth.user.id,
    });
    created++;
  }

  return NextResponse.json({
    created,
    merged,
    errorCount: errors.length,
    errors,
  });
}
