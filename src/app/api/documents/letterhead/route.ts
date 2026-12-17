import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireStaffOrAdmin, verifyCsrfRequest } from "@/lib/auth";
import { getSignedFileUrl } from "@/lib/storage";
import { formatZodError } from "@/lib/utils";

const letterheadSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  logoFileKey: z.string().optional().nullable(),
  primaryColor: z.string().default("#0c203e"),
  accentColor: z.string().default("#1a3f73"),
  companyName: z.string().min(1),
  registrationNumber: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  email: z.string().optional().nullable(),
  website: z.string().optional().nullable(),
  headerHtml: z.string().optional().nullable(),
  footerHtml: z.string().optional().nullable(),
  signatureBlockHtml: z.string().optional().nullable(),
});

export async function GET() {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const lh = await prisma.letterhead.findFirst({ where: { isDefault: true } });
  const logoUrl = lh?.logoFileKey
    ? await getSignedFileUrl(lh.logoFileKey, 1800)
    : null;

  return NextResponse.json({ item: lh, logoUrl });
}

export async function PUT(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json();
  const parsed = letterheadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const existing = await prisma.letterhead.findFirst({ where: { isDefault: true } });
  const data = { ...parsed.data };
  delete data.id;
  const saved = existing
    ? await prisma.letterhead.update({ where: { id: existing.id }, data })
    : await prisma.letterhead.create({ data: { ...data, isDefault: true } });

  return NextResponse.json({ item: saved });
}
