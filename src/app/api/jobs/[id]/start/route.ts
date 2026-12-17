import { NextResponse } from "next/server";
import {
  canUserAccessJob,
  requireStaffOrAdmin,
  verifyCsrfRequest,
} from "@/lib/auth";
import { transitionJobStatus } from "@/lib/job-service";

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

  const job = await transitionJobStatus({
    jobId: id,
    toStatus: "IN_PROGRESS",
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    note: "Started work on site",
  });

  return NextResponse.json({ item: job });
}
