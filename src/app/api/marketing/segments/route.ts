import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { buildSegmentWhere, type SegmentFilterRules } from "@/lib/marketing-segments";
import { formatZodError } from "@/lib/utils";

const segmentSchema = z.object({
  name: z.string().min(1, "Segment name is required"),
  description: z.string().optional().nullable(),
  filterRules: z.object({
    source: z.string().optional(),
    leadStatus: z.string().optional(),
    serviceTypeId: z.string().optional(),
    lastJobWithinDays: z.number().int().positive().optional(),
    tags: z.array(z.string()).optional(),
    nurtureOnly: z.boolean().optional(),
  }),
});

export async function GET() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const segments = await prisma.segment.findMany({
    orderBy: { name: "asc" },
  });

  const items = await Promise.all(
    segments.map(async (seg) => {
      const matchCount = await prisma.contact.count({
        where: buildSegmentWhere((seg.filterRules as SegmentFilterRules) || {}),
      });
      return { ...seg, matchCount };
    })
  );

  return NextResponse.json({ items });
}

export async function POST(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json();
  const parsed = segmentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const created = await prisma.segment.create({
    data: {
      name: parsed.data.name.trim(),
      description: parsed.data.description?.trim() || null,
      filterRules: parsed.data.filterRules,
    },
  });

  return NextResponse.json({ item: created }, { status: 201 });
}
