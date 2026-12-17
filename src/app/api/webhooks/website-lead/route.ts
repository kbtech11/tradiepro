import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { sha256 } from "@/lib/crypto";
import { createIngestedLead } from "@/lib/lead-ingest";
import { formatZodError } from "@/lib/utils";

const schema = z.object({
  name: z.string().min(1, "Name is required"),
  phone: z.string().optional().nullable(),
  email: z.string().email().or(z.literal("")).optional().nullable(),
  address: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  serviceTypeId: z.string().optional().nullable(),
  utmSource: z.string().optional().nullable(),
  utmMedium: z.string().optional().nullable(),
  utmCampaign: z.string().optional().nullable(),
  utmContent: z.string().optional().nullable(),
  utmTerm: z.string().optional().nullable(),
  gclid: z.string().optional().nullable(),
  fbclid: z.string().optional().nullable(),
});

export async function POST(req: Request) {
  const apiKey = req.headers.get("x-api-key") || "";
  if (!apiKey) {
    return NextResponse.json({ error: "Missing x-api-key header" }, { status: 401 });
  }

  const keyRecord = await prisma.apiKey.findUnique({
    where: { keyHash: sha256(apiKey) },
  });
  if (!keyRecord || !keyRecord.isActive || !keyRecord.scopes.includes("leads:write")) {
    return NextResponse.json({ error: "Invalid or revoked API key" }, { status: 401 });
  }

  await prisma.apiKey.update({
    where: { id: keyRecord.id },
    data: { lastUsedAt: new Date() },
  });

  const body = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const lead = await createIngestedLead({
    ...parsed.data,
    email: parsed.data.email || null,
    source: "WEBSITE",
  });

  return NextResponse.json({ ok: true, leadId: lead.id }, { status: 201 });
}
