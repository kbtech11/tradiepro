import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  canUserAccessJob,
  requireStaffOrAdmin,
  verifyCsrfRequest,
} from "@/lib/auth";
import { getSignedFileUrl } from "@/lib/storage";
import { formatZodError } from "@/lib/utils";
import { JobPriority } from "@prisma/client";

const updateJobSchema = z.object({
  title: z.string().min(1).optional(),
  description: z.string().optional().nullable(),
  siteAddress: z.string().min(1).optional(),
  priority: z.nativeEnum(JobPriority).optional(),
  scheduledStart: z.string().datetime().optional().nullable(),
  estimatedDurationMinutes: z.number().int().min(15).optional(),
  materialsRequired: z.array(z.string()).optional(),
  materialsUsed: z.array(z.string()).optional(),
  assignedStaffIds: z.array(z.string()).optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  if (!(await canUserAccessJob(auth.user, id))) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const job = await prisma.job.findUnique({
    where: { id },
    include: {
      client: true,
      serviceType: true,
      booking: true,
      quote: true,
      assignments: {
        include: { staff: { select: { id: true, name: true, email: true, phone: true } } },
      },
      photos: {
        where: { deletedAt: null },
        include: { uploadedBy: { select: { id: true, name: true } } },
        orderBy: { uploadedAt: "desc" },
      },
      notes: {
        where: { deletedAt: null },
        include: { author: { select: { id: true, name: true, role: true } } },
        orderBy: { createdAt: "desc" },
      },
      statusHistory: {
        include: { changedBy: { select: { id: true, name: true } } },
        orderBy: { createdAt: "desc" },
      },
      messages: { orderBy: { createdAt: "asc" } },
      invoices: {
        where: { deletedAt: null },
        select: { id: true, invoiceNumber: true, status: true, totalCents: true },
      },
    },
  });

  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const photosWithUrls = await Promise.all(
    job.photos.map(async (p) => ({
      ...p,
      signedUrl: await getSignedFileUrl(p.fileKey, 1800, p.fileName),
    }))
  );

  return NextResponse.json({ item: { ...job, photos: photosWithUrls } });
}

export async function PATCH(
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
  const parsed = updateJobSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const { assignedStaffIds, scheduledStart, ...rest } = parsed.data;

  const updated = await prisma.$transaction(async (tx) => {
    const job = await tx.job.update({
      where: { id },
      data: {
        ...rest,
        ...(scheduledStart !== undefined
          ? { scheduledStart: scheduledStart ? new Date(scheduledStart) : null }
          : {}),
      },
    });

    if (auth.user.role === "ADMIN" && assignedStaffIds) {
      await tx.jobAssignment.deleteMany({ where: { jobId: id } });
      if (assignedStaffIds.length > 0) {
        await tx.jobAssignment.createMany({
          data: assignedStaffIds.map((staffId) => ({
            jobId: id,
            staffId,
            assignedById: auth.user.id,
          })),
        });
      }
    }

    return job;
  });

  return NextResponse.json({ item: updated });
}
