import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  canUserAccessJob,
  requireAdmin,
  requireStaffOrAdmin,
  verifyCsrfRequest,
} from "@/lib/auth";

const patchSchema = z.object({
  clientVisible: z.boolean().optional(),
  caption: z.string().optional().nullable(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string; photoId: string }> }
) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { id, photoId } = await context.params;
  const body = await req.json();
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  const updated = await prisma.jobPhoto.update({
    where: { id: photoId, jobId: id },
    data: parsed.data,
  });

  return NextResponse.json({ item: updated });
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string; photoId: string }> }
) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { id, photoId } = await context.params;
  if (!(await canUserAccessJob(auth.user, id))) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  await prisma.jobPhoto.update({
    where: { id: photoId, jobId: id },
    data: { deletedAt: new Date() },
  });

  return NextResponse.json({ ok: true });
}
