import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { generateRandomToken, sha256 } from "@/lib/crypto";
import { sendTransactionalEmail } from "@/lib/integrations";
import { formatZodError, normalizeEmail } from "@/lib/utils";

const schema = z.object({
  email: z.string().email("Valid email address is required"),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(formatZodError(parsed.error), { status: 400 });
    }

    const email = normalizeEmail(parsed.data.email);
    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true, isActive: true, deletedAt: true },
    });

    if (user && user.isActive && !user.deletedAt) {
      const rawToken = generateRandomToken(32);
      const tokenHash = sha256(rawToken);
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

      await prisma.verificationToken.create({
        data: {
          tokenHash,
          userId: user.id,
          email: user.email,
          type: "PASSWORD_RESET",
          expiresAt,
        },
      });

      const appUrl = process.env.APP_URL || "http://localhost:3000";
      const resetUrl = `${appUrl}/set-password?token=${rawToken}`;
      await sendTransactionalEmail({
        to: user.email,
        subject: "Reset your TradiePro password",
        html: `<p>Hi ${user.name},</p><p>Click the link below to reset your TradiePro password (valid for 1 hour):</p><p><a href="${resetUrl}">${resetUrl}</a></p>`,
      }).catch(() => undefined);
    }

    return NextResponse.json({
      ok: true,
      message:
        "If an active account exists for that email, password reset instructions have been sent.",
    });
  } catch (err) {
    console.error("Forgot password error:", err);
    return NextResponse.json({ error: "Request failed" }, { status: 500 });
  }
}
