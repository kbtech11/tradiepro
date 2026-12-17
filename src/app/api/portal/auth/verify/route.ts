import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { attachSessionCookies, createUserSession, getClientIp } from "@/lib/auth";
import { sha256 } from "@/lib/crypto";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const token = url.searchParams.get("token") || "";
  if (!token) {
    return NextResponse.redirect(new URL("/portal/login?error=missing", req.url));
  }

  const record = await prisma.verificationToken.findUnique({
    where: { tokenHash: sha256(token) },
    include: { user: true },
  });

  if (
    !record ||
    record.usedAt ||
    record.expiresAt < new Date() ||
    !record.user ||
    !record.user.isActive ||
    record.type !== "CLIENT_MAGIC_LOGIN"
  ) {
    return NextResponse.redirect(new URL("/portal/login?error=expired", req.url));
  }

  await prisma.verificationToken.update({
    where: { id: record.id },
    data: { usedAt: new Date() },
  });

  const ip = await getClientIp();
  const { rawToken, csrfToken, expiresAt } = await createUserSession(
    record.user.id,
    req.headers.get("user-agent"),
    ip
  );

  const res = NextResponse.redirect(new URL("/portal", req.url));
  attachSessionCookies(res, rawToken, csrfToken, expiresAt);
  return res;
}
