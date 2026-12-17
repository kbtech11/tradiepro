import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { formatZodError } from "@/lib/utils";
import { SuppressionReason } from "@prisma/client";

const schema = z.object({
  email: z.string().email(),
  reason: z.nativeEnum(SuppressionReason).default("MANUAL"),
});

export async function GET() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const items = await prisma.suppression.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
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
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const email = parsed.data.email.trim().toLowerCase();
  const item = await prisma.suppression.upsert({
    where: { email },
    update: { reason: parsed.data.reason, source: "admin" },
    create: { email, reason: parsed.data.reason, source: "admin" },
  });

  await prisma.contact.updateMany({
    where: { email },
    data: { unsubscribedAt: new Date() },
  });

  return NextResponse.json({ item }, { status: 201 });
}

export async function DELETE(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

  await prisma.suppression.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
