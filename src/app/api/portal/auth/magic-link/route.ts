import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { generateRandomToken, sha256 } from "@/lib/crypto";
import { sendTransactionalEmail } from "@/lib/integrations";
import { formatZodError, normalizeEmail } from "@/lib/utils";

const schema = z.object({
  email: z.string().email("Valid email is required"),
});

export async function POST(req: Request) {
  const body = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const email = normalizeEmail(parsed.data.email);
  const client = await prisma.client.findFirst({
    where: { email, deletedAt: null },
  });

  if (client) {
    let portalUser = await prisma.user.findUnique({
      where: { email },
    });
    if (!portalUser) {
      portalUser = await prisma.user.create({
        data: {
          email,
          name: client.name,
          phone: client.phone,
          role: "CLIENT",
          clientId: client.id,
          isActive: true,
        },
      });
    }

    if (portalUser.role === "CLIENT" && portalUser.isActive) {
      const rawToken = generateRandomToken(32);
      await prisma.verificationToken.create({
        data: {
          tokenHash: sha256(rawToken),
          userId: portalUser.id,
          email,
          type: "CLIENT_MAGIC_LOGIN",
          expiresAt: new Date(Date.now() + 30 * 60 * 1000),
        },
      });
      const appUrl = process.env.APP_URL || "http://localhost:3000";
      const magicUrl = `${appUrl}/api/portal/auth/verify?token=${rawToken}`;
      await sendTransactionalEmail({
        to: email,
        subject: "Your TradiePro Client Portal Sign-In Link",
        html: `<p>Hi ${client.name},</p><p>Click below to sign in to your Client Portal (valid for 30 minutes):</p><p><a href="${magicUrl}">${magicUrl}</a></p>`,
      }).catch(() => undefined);
    }
  }

  return NextResponse.json({
    ok: true,
    message:
      "If your email matches a client record, a secure sign-in link has been sent.",
  });
}
