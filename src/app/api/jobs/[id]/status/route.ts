import { NextResponse } from "next/server";
import { z } from "zod";
import {
  canUserAccessJob,
  requireStaffOrAdmin,
  verifyCsrfRequest,
} from "@/lib/auth";
import { JobPhotoGateError, transitionJobStatus } from "@/lib/job-service";
import { formatZodError } from "@/lib/utils";
import { JobStatus } from "@prisma/client";

const schema = z.object({
  status: z.nativeEnum(JobStatus),
  note: z.string().optional().nullable(),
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

  try {
    const job = await transitionJobStatus({
      jobId: id,
      toStatus: parsed.data.status,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      note: parsed.data.note,
    });
    return NextResponse.json({ item: job });
  } catch (err) {
    if (err instanceof JobPhotoGateError) {
      return NextResponse.json({ error: err.message }, { status: 422 });
    }
    const msg = err instanceof Error ? err.message : "Failed to update status";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
