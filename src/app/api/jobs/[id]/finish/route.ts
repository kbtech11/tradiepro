import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  canUserAccessJob,
  requireStaffOrAdmin,
  verifyCsrfRequest,
} from "@/lib/auth";
import { JobPhotoGateError, transitionJobStatus } from "@/lib/job-service";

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

  const existing = await prisma.job.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  try {
    const job = await transitionJobStatus({
      jobId: id,
      toStatus: "COMPLETED",
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      note: "Finished work on site",
    });

    // Auto-build timesheet from Start/Finish timestamps (NO GPS)
    const startTime = existing.startedAt ?? new Date(Date.now() - 60 * 60 * 1000);
    const endTime = job.completedAt ?? new Date();
    const totalMinutes = Math.max(
      1,
      Math.round((endTime.getTime() - startTime.getTime()) / 60000)
    );

    const timesheet = await prisma.timesheet.create({
      data: {
        staffId: auth.user.id,
        jobId: job.id,
        startTime,
        endTime,
        breakMinutes: 0,
        totalMinutes,
        isManual: false,
        status: "PENDING",
        notes: `Auto-generated from ${job.jobNumber} Start/Finish`,
      },
    });

    return NextResponse.json({ item: job, timesheet });
  } catch (err) {
    if (err instanceof JobPhotoGateError) {
      return NextResponse.json({ error: err.message }, { status: 422 });
    }
    const msg = err instanceof Error ? err.message : "Failed to finish job";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
