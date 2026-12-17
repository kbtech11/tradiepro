import { prisma } from "./prisma";
import { sendTransactionalEmail } from "./integrations";

export async function notifyUser(params: {
  userId: string;
  type: string;
  title: string;
  message: string;
  linkUrl?: string;
  sendEmail?: boolean;
}) {
  const notification = await prisma.notification.create({
    data: {
      userId: params.userId,
      type: params.type,
      title: params.title,
      message: params.message,
      linkUrl: params.linkUrl,
    },
  });

  if (params.sendEmail) {
    const user = await prisma.user.findUnique({
      where: { id: params.userId },
      select: { email: true, name: true, isActive: true },
    });
    if (user?.isActive && user.email) {
      const appUrl = process.env.APP_URL || "http://localhost:3000";
      const linkHtml = params.linkUrl
        ? `<p><a href="${appUrl}${params.linkUrl}">View in TradiePro</a></p>`
        : "";
      await sendTransactionalEmail({
        to: user.email,
        subject: `[TradiePro] ${params.title}`,
        html: `<p>Hi ${user.name},</p><p>${params.message}</p>${linkHtml}`,
      }).catch(() => undefined);
    }
  }

  return notification;
}

export async function notifyAdmins(params: {
  type: string;
  title: string;
  message: string;
  linkUrl?: string;
  sendEmail?: boolean;
}) {
  const admins = await prisma.user.findMany({
    where: { role: "ADMIN", isActive: true, deletedAt: null },
    select: { id: true },
  });

  await Promise.all(
    admins.map((admin) =>
      notifyUser({
        userId: admin.id,
        type: params.type,
        title: params.title,
        message: params.message,
        linkUrl: params.linkUrl,
        sendEmail: params.sendEmail,
      })
    )
  );
}
