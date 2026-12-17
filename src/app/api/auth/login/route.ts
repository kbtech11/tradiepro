import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  attachSessionCookies,
  checkLoginRateLimit,
  createUserSession,
  getClientIp,
  recordLoginAttempt,
  verifyPassword,
} from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { formatZodError, normalizeEmail } from "@/lib/utils";

const loginSchema = z.object({
  email: z.string().email("Valid email address is required"),
  password: z.string().min(1, "Password is required"),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(formatZodError(parsed.error), { status: 400 });
    }

    const email = normalizeEmail(parsed.data.email);
    const ip = await getClientIp();

    const rate = await checkLoginRateLimit(email, ip);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          error: `Too many failed login attempts. Try again in ${rate.retryAfterMinutes} minutes.`,
        },
        { status: 429 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        passwordHash: true,
        isActive: true,
        deletedAt: true,
        clientId: true,
      },
    });

    if (!user || !user.passwordHash || !user.isActive || user.deletedAt) {
      await recordLoginAttempt(email, ip, false);
      return NextResponse.json(
        { error: "Invalid email or password" },
        { status: 401 }
      );
    }

    const valid = await verifyPassword(parsed.data.password, user.passwordHash);
    if (!valid) {
      await recordLoginAttempt(email, ip, false);
      return NextResponse.json(
        { error: "Invalid email or password" },
        { status: 401 }
      );
    }

    await recordLoginAttempt(email, ip, true);
    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const userAgent = req.headers.get("user-agent");
    const { rawToken, csrfToken, expiresAt } = await createUserSession(
      user.id,
      userAgent,
      ip
    );

    await recordAuditLog({
      actorUserId: user.id,
      actorEmail: user.email,
      action: "USER_LOGIN",
      entityType: "User",
      entityId: user.id,
      ipAddress: ip,
    });

    const res = NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        clientId: user.clientId,
      },
    });
    attachSessionCookies(res, rawToken, csrfToken, expiresAt);
    return res;
  } catch (err) {
    console.error("Login error:", err);
    return NextResponse.json(
      { error: "Unable to process login request" },
      { status: 500 }
    );
  }
}
