import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { canUserAccessJob, requireAuth, verifyCsrfRequest } from "@/lib/auth";
import { sendTransactionalEmail } from "@/lib/integrations";
import { notifyAdmins, notifyUser } from "@/lib/notifications";
import { formatZodError } from "@/lib/utils";

const msgSchema = z.object({
  content: z.string().min(1, "Message cannot be empty"),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  if (!(await canUserAccessJob(auth.user, id))) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const items = await prisma.jobMessage.findMany({
    where: { jobId: id },
    orderBy: { createdAt: "asc" },
  });

  return NextResponse.json({ items });
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  if (!(await canUserAccessJob(auth.user, id))) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const body = await req.json();
  const parsed = msgSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const job = await prisma.job.findUnique({
    where: { id },
    include: { client: true, assignments: true },
  });
  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const message = await prisma.jobMessage.create({
    data: {
      jobId: id,
      senderUserId: auth.user.id,
      senderRole: auth.user.role,
      senderName: auth.user.name,
      content: parsed.data.content.trim(),
    },
  });

  // Two-way notification
  if (auth.user.role === "CLIENT") {
    await notifyAdmins({
      type: "CLIENT_MESSAGE",
      title: `Client message on ${job.jobNumber}`,
      message: `${auth.user.name}: ${message.content.slice(0, 120)}`,
      linkUrl: `/jobs/${job.id}`,
      sendEmail: true,
    }).catch(() => undefined);
    for (const a of job.assignments) {
      await notifyUser({
        userId: a.staffId,
        type: "CLIENT_MESSAGE",
        title: `Client message on ${job.jobNumber}`,
        message: message.content.slice(0, 120),
        linkUrl: `/jobs/${job.id}`,
        sendEmail: true,
      }).catch(() => undefined);
    }
  } else if (job.client.email) {
    const appUrl = process.env.APP_URL || "http://localhost:3000";
    await sendTransactionalEmail({
      to: job.client.email,
      subject: `New message regarding Job ${job.jobNumber}`,
      html: `<p>Hi ${job.client.name},</p><p><strong>${auth.user.name}</strong> sent a message on job ${job.jobNumber}:</p><blockquote>${message.content}</blockquote><p><a href="${appUrl}/portal">Reply in Client Portal</a></p>`,
    }).catch(() => undefined);
  }

  return NextResponse.json({ item: message }, { status: 201 });
}
