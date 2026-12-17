import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { formatZodError, toCsv } from "@/lib/utils";

const contactSchema = z.object({
  email: z.string().email("Valid email is required"),
  firstName: z.string().optional().nullable(),
  lastName: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  company: z.string().optional().nullable(),
  source: z.string().optional().nullable(),
  tags: z.array(z.string()).default([]),
  listId: z.string().optional().nullable(),
});

export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const url = new URL(req.url);
  const search = url.searchParams.get("search")?.trim() || "";
  const tag = url.searchParams.get("tag")?.trim() || "";
  const format = url.searchParams.get("format") || "json";
  const page = Math.max(1, Number(url.searchParams.get("page") || "1"));
  const pageSize = Math.min(200, Math.max(1, Number(url.searchParams.get("pageSize") || "50")));

  const where = {
    deletedAt: null,
    ...(tag ? { tags: { has: tag } } : {}),
    ...(search
      ? {
          OR: [
            { email: { contains: search, mode: "insensitive" as const } },
            { firstName: { contains: search, mode: "insensitive" as const } },
            { lastName: { contains: search, mode: "insensitive" as const } },
            { company: { contains: search, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  if (format === "csv") {
    const all = await prisma.contact.findMany({
      where,
      orderBy: { createdAt: "desc" },
    });
    const csv = toCsv(
      ["Email", "First Name", "Last Name", "Phone", "Company", "Source", "Tags", "Unsubscribed"],
      all.map((c) => [
        c.email,
        c.firstName,
        c.lastName,
        c.phone,
        c.company,
        c.source,
        c.tags.join(", "),
        c.unsubscribedAt ? c.unsubscribedAt.toISOString() : "",
      ])
    );
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="marketing-contacts.csv"',
      },
    });
  }

  const [items, total] = await Promise.all([
    prisma.contact.findMany({
      where,
      include: {
        lists: { include: { list: { select: { id: true, name: true } } } },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.contact.count({ where }),
  ]);

  return NextResponse.json({ items, total, page, pageSize });
}

export async function POST(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json();
  const parsed = contactSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const email = parsed.data.email.trim().toLowerCase();
  const contact = await prisma.contact.upsert({
    where: { email },
    update: {
      firstName: parsed.data.firstName ?? undefined,
      lastName: parsed.data.lastName ?? undefined,
      phone: parsed.data.phone ?? undefined,
      company: parsed.data.company ?? undefined,
      source: parsed.data.source ?? undefined,
      ...(parsed.data.tags.length > 0 ? { tags: parsed.data.tags } : {}),
      deletedAt: null,
    },
    create: {
      email,
      firstName: parsed.data.firstName || null,
      lastName: parsed.data.lastName || null,
      phone: parsed.data.phone || null,
      company: parsed.data.company || null,
      source: parsed.data.source || "MANUAL",
      tags: parsed.data.tags,
      consentGiven: true,
    },
  });

  if (parsed.data.listId) {
    await prisma.contactListMember.upsert({
      where: {
        listId_contactId: {
          listId: parsed.data.listId,
          contactId: contact.id,
        },
      },
      update: {},
      create: {
        listId: parsed.data.listId,
        contactId: contact.id,
      },
    });
  }

  return NextResponse.json({ item: contact }, { status: 201 });
}
