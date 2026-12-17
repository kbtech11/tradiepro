import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { getCompanyProfileSetting } from "@/lib/settings";
import { formatZodError } from "@/lib/utils";

const campaignSchema = z.object({
  name: z.string().min(1, "Campaign name is required"),
  subject: z.string().min(1, "Subject is required"),
  preheader: z.string().optional().nullable(),
  fromName: z.string().optional(),
  fromEmail: z.string().email().optional(),
  bodyHtml: z.string().min(1, "Email body HTML is required"),
  listId: z.string().optional().nullable(),
  segmentId: z.string().optional().nullable(),
});

export async function GET() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const items = await prisma.campaign.findMany({
    where: { deletedAt: null },
    include: {
      list: { select: { id: true, name: true } },
      segment: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "desc" },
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
  const parsed = campaignSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const company = await getCompanyProfileSetting();
  const created = await prisma.campaign.create({
    data: {
      name: parsed.data.name.trim(),
      subject: parsed.data.subject.trim(),
      preheader: parsed.data.preheader?.trim() || null,
      fromName: parsed.data.fromName?.trim() || company.companyName,
      fromEmail: parsed.data.fromEmail?.trim() || company.email || "noreply@tradiepro.local",
      bodyHtml: parsed.data.bodyHtml,
      listId: parsed.data.listId || null,
      segmentId: parsed.data.segmentId || null,
      status: "DRAFT",
      createdById: auth.user.id,
    },
  });

  return NextResponse.json({ item: created }, { status: 201 });
}
