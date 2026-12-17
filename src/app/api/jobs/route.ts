import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  buildJobScopeWhere,
  requireStaffOrAdmin,
  verifyCsrfRequest,
} from "@/lib/auth";
import { nextSequenceNumber } from "@/lib/sequences";
import { notifyUser } from "@/lib/notifications";
import { recordAuditLog } from "@/lib/audit";
import { formatZodError } from "@/lib/utils";
import { JobPriority, JobStatus } from "@prisma/client";

const createJobSchema = z.object({
  clientId: z.string().min(1, "Client is required"),
  serviceTypeId: z.string().optional().nullable(),
  title: z.string().min(1, "Job title is required"),
  description: z.string().optional().nullable(),
  siteAddress: z.string().min(1, "Site address is required"),
  scheduledStart: z.string().datetime().optional().nullable(),
  estimatedDurationMinutes: z.number().int().min(15).max(2880).default(60),
  priority: z.nativeEnum(JobPriority).default("MEDIUM"),
  assignedStaffIds: z.array(z.string()).default([]),
  materialsRequired: z.array(z.string()).default([]),
});

export async function GET(req: Request) {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const url = new URL(req.url);
  const status = url.searchParams.get("status")?.trim() || "";
  const staffId = url.searchParams.get("staffId")?.trim() || "";
  const clientId = url.searchParams.get("clientId")?.trim() || "";
  const serviceTypeId = url.searchParams.get("serviceTypeId")?.trim() || "";
  const dateFrom = url.searchParams.get("dateFrom");
  const dateTo = url.searchParams.get("dateTo");
  const search = url.searchParams.get("search")?.trim() || "";
  const page = Math.max(1, Number(url.searchParams.get("page") || "1"));
  const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get("pageSize") || "50")));

  const where = {
    ...buildJobScopeWhere(auth.user),
    ...(status ? { status: status as JobStatus } : {}),
    ...(clientId ? { clientId } : {}),
    ...(serviceTypeId ? { serviceTypeId } : {}),
    ...(auth.user.role === "ADMIN" && staffId
      ? { assignments: { some: { staffId } } }
      : {}),
    ...(dateFrom || dateTo
      ? {
          scheduledStart: {
            ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
            ...(dateTo ? { lte: new Date(dateTo) } : {}),
          },
        }
      : {}),
    ...(search
      ? {
          OR: [
            { jobNumber: { contains: search, mode: "insensitive" as const } },
            { title: { contains: search, mode: "insensitive" as const } },
            { siteAddress: { contains: search, mode: "insensitive" as const } },
            { client: { name: { contains: search, mode: "insensitive" as const } } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.job.findMany({
      where,
      include: {
        client: { select: { id: true, name: true, phone: true, email: true } },
        serviceType: { select: { id: true, name: true } },
        assignments: {
          include: { staff: { select: { id: true, name: true } } },
        },
        _count: {
          select: { photos: true, notes: true, invoices: true },
        },
      },
      orderBy: [{ scheduledStart: "asc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.job.count({ where }),
  ]);

  return NextResponse.json({ items, total, page, pageSize });
}

export async function POST(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json();
  const parsed = createJobSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const staffIds =
    auth.user.role === "ADMIN"
      ? parsed.data.assignedStaffIds
      : [auth.user.id];

  const scheduledStart = parsed.data.scheduledStart
    ? new Date(parsed.data.scheduledStart)
    : null;
  const scheduledEnd = scheduledStart
    ? new Date(
        scheduledStart.getTime() +
          parsed.data.estimatedDurationMinutes * 60 * 1000
      )
    : null;

  const job = await prisma.$transaction(async (tx) => {
    const jobNumber = await nextSequenceNumber("JOB", tx);
    const created = await tx.job.create({
      data: {
        jobNumber,
        clientId: parsed.data.clientId,
        serviceTypeId: parsed.data.serviceTypeId || null,
        title: parsed.data.title.trim(),
        description: parsed.data.description || null,
        siteAddress: parsed.data.siteAddress.trim(),
        scheduledStart,
        scheduledEnd,
        estimatedDurationMinutes: parsed.data.estimatedDurationMinutes,
        priority: parsed.data.priority,
        status: "SCHEDULED",
        materialsRequired: parsed.data.materialsRequired,
        createdById: auth.user.id,
        assignments: {
          create: staffIds.map((staffId) => ({
            staffId,
            assignedById: auth.user.id,
          })),
        },
        statusHistory: {
          create: {
            fromStatus: null,
            toStatus: "SCHEDULED",
            changedById: auth.user.id,
            note: "Job created",
          },
        },
      },
    });

    await recordAuditLog(
      {
        actorUserId: auth.user.id,
        actorEmail: auth.user.email,
        action: "JOB_CREATED",
        entityType: "Job",
        entityId: created.id,
        afterData: { jobNumber, title: created.title },
      },
      tx
    );

    return created;
  });

  for (const sid of staffIds) {
    await notifyUser({
      userId: sid,
      type: "JOB_ASSIGNED",
      title: `Assigned to ${job.jobNumber}`,
      message: `${job.title} at ${job.siteAddress}`,
      linkUrl: `/jobs/${job.id}`,
    }).catch(() => undefined);
  }

  return NextResponse.json({ item: job }, { status: 201 });
}
