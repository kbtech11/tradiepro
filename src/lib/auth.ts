import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "./prisma";
import { generateRandomToken, sha256, signHmac, verifyHmac } from "./crypto";
import type { Prisma, UserRole } from "@prisma/client";

export const SESSION_COOKIE_NAME = "tp_session";
export const CSRF_COOKIE_NAME = "tp_csrf";
export const SESSION_TTL_DAYS = 7;

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  avatarKey: string | null;
  role: UserRole;
  clientId: string | null;
  isActive: boolean;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function getClientIp(): Promise<string> {
  const h = await headers();
  const fwd = h.get("x-forwarded-for");
  if (fwd) {
    return fwd.split(",")[0]?.trim() || "unknown";
  }
  return h.get("x-real-ip") || "127.0.0.1";
}

export async function checkLoginRateLimit(
  email: string,
  ipAddress: string
): Promise<{ allowed: boolean; retryAfterMinutes?: number }> {
  const windowStart = new Date(Date.now() - 15 * 60 * 1000);
  const [emailFails, ipFails] = await Promise.all([
    prisma.loginAttempt.count({
      where: {
        email: email.toLowerCase().trim(),
        success: false,
        createdAt: { gte: windowStart },
      },
    }),
    prisma.loginAttempt.count({
      where: {
        ipAddress,
        success: false,
        createdAt: { gte: windowStart },
      },
    }),
  ]);

  if (emailFails >= 8 || ipFails >= 25) {
    return { allowed: false, retryAfterMinutes: 15 };
  }
  return { allowed: true };
}

export async function recordLoginAttempt(
  email: string,
  ipAddress: string,
  success: boolean
) {
  await prisma.loginAttempt.create({
    data: {
      email: email.toLowerCase().trim(),
      ipAddress,
      success,
    },
  });
}

export async function createUserSession(
  userId: string,
  userAgent?: string | null,
  ipAddress?: string | null
): Promise<{ rawToken: string; csrfToken: string; expiresAt: Date }> {
  const rawToken = generateRandomToken(32);
  const tokenHash = sha256(rawToken);
  const expiresAt = new Date(
    Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000
  );

  await prisma.session.create({
    data: {
      tokenHash,
      userId,
      expiresAt,
      userAgent: userAgent?.slice(0, 300) ?? null,
      ipAddress: ipAddress ?? null,
    },
  });

  const csrfNonce = generateRandomToken(16);
  const csrfToken = `${csrfNonce}.${signHmac(csrfNonce)}`;

  return { rawToken, csrfToken, expiresAt };
}

export function attachSessionCookies(
  res: NextResponse,
  rawToken: string,
  csrfToken: string,
  expiresAt: Date
) {
  const isProd = process.env.NODE_ENV === "production";
  res.cookies.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProd,
    expires: expiresAt,
    path: "/",
  });
  res.cookies.set(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false, // readable by same-origin client JS to echo in x-csrf-token header
    sameSite: "lax",
    secure: isProd,
    expires: expiresAt,
    path: "/",
  });
}

export function clearSessionCookies(res: NextResponse) {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    expires: new Date(0),
    path: "/",
  });
  res.cookies.set(CSRF_COOKIE_NAME, "", {
    httpOnly: false,
    sameSite: "lax",
    expires: new Date(0),
    path: "/",
  });
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawToken) return null;

  const tokenHash = sha256(rawToken);
  const session = await prisma.session.findUnique({
    where: { tokenHash },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          phone: true,
          avatarKey: true,
          role: true,
          clientId: true,
          isActive: true,
          deletedAt: true,
        },
      },
    },
  });

  if (!session) return null;
  if (session.expiresAt < new Date()) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => undefined);
    return null;
  }
  if (!session.user.isActive || session.user.deletedAt) {
    return null;
  }

  return {
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
    phone: session.user.phone,
    avatarKey: session.user.avatarKey,
    role: session.user.role,
    clientId: session.user.clientId,
    isActive: session.user.isActive,
  };
}

export async function verifyCsrfRequest(req: Request): Promise<boolean> {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return true;
  }
  // Check Origin / Host if present
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) {
        return false;
      }
    } catch {
      return false;
    }
  }
  const cookieStore = await cookies();
  const cookieCsrf = cookieStore.get(CSRF_COOKIE_NAME)?.value;
  const headerCsrf = req.headers.get("x-csrf-token");
  // If browser sent session cookie, verify double-submit CSRF if header provided OR require same-origin
  if (cookieCsrf && headerCsrf) {
    if (cookieCsrf !== headerCsrf) return false;
    const [nonce, sig] = headerCsrf.split(".");
    if (!nonce || !sig || !verifyHmac(nonce, sig)) return false;
  }
  return true;
}

export type AuthResult =
  | { user: SessionUser; errorResponse?: never }
  | { user?: never; errorResponse: NextResponse };

export async function requireAuth(
  allowedRoles?: UserRole[]
): Promise<AuthResult> {
  const user = await getSessionUser();
  if (!user) {
    return {
      errorResponse: NextResponse.json(
        { error: "Authentication required" },
        { status: 401 }
      ),
    };
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return {
      errorResponse: NextResponse.json(
        { error: "Forbidden: insufficient permissions" },
        { status: 403 }
      ),
    };
  }
  return { user };
}

export async function requireAdmin(): Promise<AuthResult> {
  return requireAuth(["ADMIN"]);
}

export async function requireStaffOrAdmin(): Promise<AuthResult> {
  return requireAuth(["ADMIN", "STAFF"]);
}

// ============================================================================
// OBJECT-LEVEL AUTHORIZATION HELPERS (Server-enforced data isolation)
// ============================================================================

export function buildLeadScopeWhere(user: SessionUser): Prisma.LeadWhereInput {
  if (user.role === "ADMIN") {
    return { deletedAt: null };
  }
  if (user.role === "STAFF") {
    return {
      deletedAt: null,
      OR: [{ assignedStaffId: user.id }, { createdById: user.id }],
    };
  }
  // CLIENT users cannot access CRM leads
  return { id: "__forbidden__" };
}

export function buildClientScopeWhere(user: SessionUser): Prisma.ClientWhereInput {
  if (user.role === "ADMIN") {
    return { deletedAt: null };
  }
  if (user.role === "STAFF") {
    return {
      deletedAt: null,
      OR: [
        { assignedStaffId: user.id },
        { createdById: user.id },
        { leads: { some: { assignedStaffId: user.id, deletedAt: null } } },
        { jobs: { some: { assignments: { some: { staffId: user.id } }, deletedAt: null } } },
        { bookings: { some: { assignedStaffId: user.id, deletedAt: null } } },
      ],
    };
  }
  if (user.role === "CLIENT" && user.clientId) {
    return { id: user.clientId, deletedAt: null };
  }
  return { id: "__forbidden__" };
}

export function buildBookingScopeWhere(user: SessionUser): Prisma.BookingWhereInput {
  if (user.role === "ADMIN") {
    return { deletedAt: null };
  }
  if (user.role === "STAFF") {
    return {
      deletedAt: null,
      OR: [{ assignedStaffId: user.id }, { createdById: user.id }],
    };
  }
  if (user.role === "CLIENT" && user.clientId) {
    return { deletedAt: null, clientId: user.clientId };
  }
  return { id: "__forbidden__" };
}

export function buildJobScopeWhere(user: SessionUser): Prisma.JobWhereInput {
  if (user.role === "ADMIN") {
    return { deletedAt: null };
  }
  if (user.role === "STAFF") {
    return {
      deletedAt: null,
      assignments: { some: { staffId: user.id } },
    };
  }
  if (user.role === "CLIENT" && user.clientId) {
    return {
      deletedAt: null,
      clientId: user.clientId,
    };
  }
  return { id: "__forbidden__" };
}

export function canStaffAccessRecordOwner(
  user: SessionUser,
  ownerIds: Array<string | null | undefined>
): boolean {
  if (user.role === "ADMIN") return true;
  if (user.role !== "STAFF") return false;
  return ownerIds.includes(user.id);
}

export async function canUserAccessJob(
  user: SessionUser,
  jobId: string
): Promise<boolean> {
  if (user.role === "ADMIN") return true;
  const count = await prisma.job.count({
    where: {
      id: jobId,
      ...buildJobScopeWhere(user),
    },
  });
  return count > 0;
}

export async function canUserAccessLead(
  user: SessionUser,
  leadId: string
): Promise<boolean> {
  if (user.role === "ADMIN") return true;
  if (user.role !== "STAFF") return false;
  const count = await prisma.lead.count({
    where: {
      id: leadId,
      ...buildLeadScopeWhere(user),
    },
  });
  return count > 0;
}

export async function canUserAccessBooking(
  user: SessionUser,
  bookingId: string
): Promise<boolean> {
  if (user.role === "ADMIN") return true;
  const count = await prisma.booking.count({
    where: {
      id: bookingId,
      ...buildBookingScopeWhere(user),
    },
  });
  return count > 0;
}
