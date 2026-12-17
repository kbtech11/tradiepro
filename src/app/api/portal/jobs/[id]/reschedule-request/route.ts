import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth, verifyCsrfRequest } from "@/lib/auth";
import { notifyAdmins, notifyUser } from "@/lib/notifications";
import { formatZodError } from "@/lib/utils";

const schema = z.object({
  preferredDate: z.string().min(1, "Preferred date/time is required"),
  reason: z.string().min(2, "Reason is required"),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAuth(["CLIENT"]);
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const job = await prisma.job.findUnique({
    where: { id },
    include: { assignments: true, client: true },
  });
  if (!job || job.deletedAt || job.clientId !== auth.user.clientId) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const body = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  await prisma.jobNote.create({
    data: {
      jobId: job.id,
      authorId: auth.user.id,
      content: `Client requested reschedule to ${parsed.data.preferredDate}. Reason: ${parsed.data.reason}`,
      isInternal: false,
    },
  });

  await notifyAdmins({
    type: "RESCHEDULE_REQUESTED",
    title: `Reschedule Request: ${job.jobNumber}`,
    message: `${job.client.name} requested ${parsed.data.preferredDate} (${parsed.data.reason})`,
    linkUrl: `/jobs/${job.id}`,
    sendEmail: true,
  }).catch(() => undefined);

  for (const a of job.assignments) {
    await notifyUser({
      userId: a.staffId,
      type: "RESCHEDULE_REQUESTED",
      title: `Reschedule Request: ${job.jobNumber}`,
      message: `${job.client.name} requested ${parsed.data.preferredDate}`,
      linkUrl: `/jobs/${job.id}`,
    }).catch(() => undefined);
  }

  return NextResponse.json({ ok: true });
}
