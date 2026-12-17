import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  canUserAccessJob,
  requireStaffOrAdmin,
  verifyCsrfRequest,
} from "@/lib/auth";
import { formatZodError } from "@/lib/utils";

const schema = z.object({
  content: z.string().min(1, "Note content is required"),
  isInternal: z.boolean().default(true),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  if (!(await canUserAccessJob(auth.user, id))) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const body = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const note = await prisma.jobNote.create({
    data: {
      jobId: id,
      authorId: auth.user.id,
      content: parsed.data.content.trim(),
      isInternal: parsed.data.isInternal,
    },
    include: { author: { select: { id: true, name: true, role: true } } },
  });

  return NextResponse.json({ item: note }, { status: 201 });
}
