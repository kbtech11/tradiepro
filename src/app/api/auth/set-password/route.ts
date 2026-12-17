import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/auth";
import { sha256 } from "@/lib/crypto";
import { recordAuditLog } from "@/lib/audit";
import { formatZodError } from "@/lib/utils";

const schema = z.object({
  token: z.string().min(10, "Invalid token"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(formatZodError(parsed.error), { status: 400 });
    }

    const tokenHash = sha256(parsed.data.token);
    const record = await prisma.verificationToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (
      !record ||
      record.usedAt ||
      record.expiresAt < new Date() ||
      !record.userId ||
      !record.user
    ) {
      return NextResponse.json(
        { error: "This link is invalid or has expired." },
        { status: 400 }
      );
    }

    const passwordHash = await hashPassword(parsed.data.password);

    await prisma.$transaction([
      prisma.user.update({
        where: { id: record.userId },
        data: { passwordHash, isActive: true },
      }),
      prisma.verificationToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
    ]);

    await recordAuditLog({
      actorUserId: record.userId,
      actorEmail: record.email,
      action: "PASSWORD_SET",
      entityType: "User",
      entityId: record.userId,
    });

    return NextResponse.json({
      ok: true,
      role: record.user.role,
      message: "Password updated successfully. You can now sign in.",
    });
  } catch (err) {
    console.error("Set password error:", err);
    return NextResponse.json(
      { error: "Unable to set password" },
      { status: 500 }
    );
  }
}
