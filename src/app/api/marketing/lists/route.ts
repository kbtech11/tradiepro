import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { formatZodError } from "@/lib/utils";

const listSchema = z.object({
  name: z.string().min(1, "List name is required"),
  description: z.string().optional().nullable(),
});

export async function GET() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const items = await prisma.contactList.findMany({
    include: {
      _count: { select: { members: true, campaigns: true } },
    },
    orderBy: { name: "asc" },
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
  const parsed = listSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const created = await prisma.contactList.create({
    data: {
      name: parsed.data.name.trim(),
      description: parsed.data.description?.trim() || null,
    },
  });

  return NextResponse.json({ item: created }, { status: 201 });
}
