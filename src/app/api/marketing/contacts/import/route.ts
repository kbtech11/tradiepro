import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import {
  parseSpreadsheetToObjects,
  validateMappedContactRows,
} from "@/lib/marketing-import";

/**
 * Supports multipart file upload (CSV or XLSX):
 * - mode=preview: returns detected column headers + first 5 sample rows
 * - mode=import (default): validates with column mapping, merges duplicates, adds to optional listId, returns report
 */
export async function POST(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const ct = req.headers.get("content-type") || "";
  let fileName = "contacts.csv";
  let buffer: Buffer;
  let mode = "import";
  let listId: string | null = null;
  let mapping: Record<string, string> = {
    email: "email",
    firstName: "firstName",
    lastName: "lastName",
    phone: "phone",
    company: "company",
    tags: "tags",
    source: "source",
  };

  if (ct.includes("multipart/form-data")) {
    const fd = await req.formData();
    const file = fd.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "CSV or XLSX file is required" }, { status: 400 });
    }
    fileName = file.name;
    buffer = Buffer.from(await file.arrayBuffer());
    mode = String(fd.get("mode") || "import");
    listId = String(fd.get("listId") || "").trim() || null;
    const rawMap = fd.get("mapping");
    if (typeof rawMap === "string" && rawMap.trim()) {
      mapping = JSON.parse(rawMap) as Record<string, string>;
    }
  } else {
    const body = (await req.json()) as {
      csvText?: string;
      mode?: string;
      listId?: string | null;
      mapping?: Record<string, string>;
    };
    if (!body.csvText) {
      return NextResponse.json({ error: "CSV content is required" }, { status: 400 });
    }
    buffer = Buffer.from(body.csvText, "utf8");
    mode = body.mode || "import";
    listId = body.listId || null;
    if (body.mapping) mapping = body.mapping;
  }

  const parsedSheet = await parseSpreadsheetToObjects({ fileName, buffer });
  if (mode === "preview") {
    return NextResponse.json({
      headers: parsedSheet.headers,
      sampleRows: parsedSheet.rows.slice(0, 5),
      totalRows: parsedSheet.rows.length,
    });
  }

  const { validRows, errors } = validateMappedContactRows(
    parsedSheet.rows,
    parsedSheet.headers,
    mapping
  );

  let created = 0;
  let merged = 0;

  for (const row of validRows) {
    const existing = await prisma.contact.findUnique({
      where: { email: row.email },
    });

    let contactId: string;
    if (existing) {
      const mergedTags = Array.from(new Set([...existing.tags, ...row.tags]));
      const updated = await prisma.contact.update({
        where: { id: existing.id },
        data: {
          firstName: existing.firstName || row.firstName || null,
          lastName: existing.lastName || row.lastName || null,
          phone: existing.phone || row.phone || null,
          company: existing.company || row.company || null,
          tags: mergedTags,
          deletedAt: null,
          ...(row.customFields
            ? {
                customFields: {
                  ...((existing.customFields as Record<string, string> | null) ?? {}),
                  ...row.customFields,
                },
              }
            : {}),
        },
      });
      contactId = updated.id;
      merged++;
    } else {
      const inserted = await prisma.contact.create({
        data: {
          email: row.email,
          firstName: row.firstName || null,
          lastName: row.lastName || null,
          phone: row.phone || null,
          company: row.company || null,
          source: row.source || "IMPORT",
          tags: row.tags,
          customFields: row.customFields,
          consentGiven: true,
        },
      });
      contactId = inserted.id;
      created++;
    }

    if (listId) {
      await prisma.contactListMember.upsert({
        where: { listId_contactId: { listId, contactId } },
        update: {},
        create: { listId, contactId },
      });
    }
  }

  return NextResponse.json({
    created,
    merged,
    errorCount: errors.length,
    errors,
  });
}
