import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireStaffOrAdmin, verifyCsrfRequest } from "@/lib/auth";
import { getSignedFileUrl, saveUploadedFile } from "@/lib/storage";
import { formatZodError } from "@/lib/utils";

export async function GET() {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const where = {
    deletedAt: null,
    ...(auth.user.role === "STAFF" ? { staffId: auth.user.id } : {}),
  };

  const items = await prisma.expense.findMany({
    where,
    include: {
      job: { select: { id: true, jobNumber: true, title: true } },
      staff: { select: { id: true, name: true } },
    },
    orderBy: { expenseDate: "desc" },
  });

  const withUrls = await Promise.all(
    items.map(async (e) => ({
      ...e,
      receiptUrl: e.receiptFileKey
        ? await getSignedFileUrl(e.receiptFileKey, 900, e.receiptFileName || "receipt")
        : null,
    }))
  );

  return NextResponse.json({ items: withUrls });
}

export async function POST(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const ct = req.headers.get("content-type") || "";
  let data: {
    jobId?: string | null;
    category: string;
    supplier?: string | null;
    description: string;
    amountCents: number;
    taxCents: number;
    expenseDate: string;
    receiptFileKey?: string | null;
    receiptFileName?: string | null;
  };

  if (ct.includes("multipart/form-data")) {
    const fd = await req.formData();
    const file = fd.get("receipt");
    let receiptFileKey: string | null = null;
    let receiptFileName: string | null = null;
    if (file instanceof File && file.size > 0) {
      const saved = await saveUploadedFile({
        buffer: Buffer.from(await file.arrayBuffer()),
        originalName: file.name,
        mimeType: file.type || "image/jpeg",
        folder: "receipts",
      });
      receiptFileKey = saved.fileKey;
      receiptFileName = saved.fileName;
    }
    data = {
      jobId: String(fd.get("jobId") || "").trim() || null,
      category: String(fd.get("category") || "Materials"),
      supplier: String(fd.get("supplier") || "").trim() || null,
      description: String(fd.get("description") || "").trim(),
      amountCents: Math.round((Number(fd.get("amountDollars") || 0)) * 100),
      taxCents: Math.round((Number(fd.get("taxDollars") || 0)) * 100),
      expenseDate: String(fd.get("expenseDate") || new Date().toISOString().slice(0, 10)),
      receiptFileKey,
      receiptFileName,
    };
  } else {
    const body = await req.json();
    const schema = z.object({
      jobId: z.string().optional().nullable(),
      category: z.string().min(1),
      supplier: z.string().optional().nullable(),
      description: z.string().min(1),
      amountCents: z.number().int().positive(),
      taxCents: z.number().int().min(0).default(0),
      expenseDate: z.string().min(1),
    });
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(formatZodError(parsed.error), { status: 400 });
    }
    data = parsed.data;
  }

  if (!data.description || data.amountCents <= 0) {
    return NextResponse.json(
      { error: "Description and positive amount are required" },
      { status: 400 }
    );
  }

  const created = await prisma.expense.create({
    data: {
      jobId: data.jobId || null,
      staffId: auth.user.id,
      createdById: auth.user.id,
      category: data.category,
      supplier: data.supplier || null,
      description: data.description,
      amountCents: data.amountCents,
      taxCents: data.taxCents,
      expenseDate: new Date(data.expenseDate),
      receiptFileKey: data.receiptFileKey || null,
      receiptFileName: data.receiptFileName || null,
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
  const updated = await prisma.expense.update({
    where: { id: body.id },
    data: {
      status: body.status,
      approvedById: auth.user.id,
      approvedAt: new Date(),
    },
  });

  return NextResponse.json({ item: updated });
}
