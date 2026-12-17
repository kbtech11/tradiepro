import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireStaffOrAdmin, verifyCsrfRequest } from "@/lib/auth";
import { formatZodError } from "@/lib/utils";
import { TemplateCategory } from "@prisma/client";

const templateSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1, "Template name is required"),
  category: z.nativeEnum(TemplateCategory),
  contentHtml: z.string().min(1, "Content is required"),
  createNewVersion: z.boolean().optional(),
});

export async function GET(req: Request) {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const url = new URL(req.url);
  const category = url.searchParams.get("category");

  const items = await prisma.documentTemplate.findMany({
    where: {
      deletedAt: null,
      ...(category ? { category: category as TemplateCategory } : {}),
      // Staff cannot read STAFF_CONTRACT templates
      ...(auth.user.role === "STAFF" ? { category: { not: "STAFF_CONTRACT" } } : {}),
    },
    orderBy: [{ name: "asc" }, { version: "desc" }],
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
  const parsed = templateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const created = await prisma.documentTemplate.create({
    data: {
      name: parsed.data.name,
      category: parsed.data.category,
      contentHtml: parsed.data.contentHtml,
      version: 1,
      createdById: auth.user.id,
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
  const parsed = templateSchema.safeParse(body);
  if (!parsed.success || !parsed.data.id) {
    return NextResponse.json({ error: "Valid template ID required" }, { status: 400 });
  }

  const existing = await prisma.documentTemplate.findUnique({
    where: { id: parsed.data.id },
  });
  if (!existing) {
    return NextResponse.json({ error: "Template not found" }, { status: 404 });
  }

  if (parsed.data.createNewVersion) {
    const nextVersion = await prisma.documentTemplate.create({
      data: {
        name: parsed.data.name,
        category: parsed.data.category,
        contentHtml: parsed.data.contentHtml,
        version: existing.version + 1,
        parentTemplateId: existing.parentTemplateId || existing.id,
        createdById: auth.user.id,
      },
    });
    return NextResponse.json({ item: nextVersion });
  }

  const updated = await prisma.documentTemplate.update({
    where: { id: existing.id },
    data: {
      name: parsed.data.name,
      category: parsed.data.category,
      contentHtml: parsed.data.contentHtml,
    },
  });

  return NextResponse.json({ item: updated });
}
