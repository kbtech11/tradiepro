import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { generateRandomToken, sha256 } from "@/lib/crypto";
import { sendTransactionalEmail } from "@/lib/integrations";
import { recordAuditLog } from "@/lib/audit";
import { formatZodError, normalizeEmail } from "@/lib/utils";
import { PayBasis, StaffType } from "@prisma/client";

const createStaffSchema = z.object({
  name: z.string().min(1, "Name is required"),
  email: z.string().email("Valid email required"),
  phone: z.string().optional().nullable(),
  role: z.enum(["ADMIN", "STAFF"]).default("STAFF"),
  staffType: z.nativeEnum(StaffType).default("EMPLOYEE"),
  roleTitle: z.string().min(1).default("Technician"),
  payBasis: z.nativeEnum(PayBasis).default("HOURLY"),
  rateCents: z.number().int().min(0).default(0),
  startDate: z.string().optional().nullable(),
  abnOrTaxId: z.string().optional().nullable(),
});

export async function GET() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const staff = await prisma.user.findMany({
    where: { deletedAt: null, role: { in: ["ADMIN", "STAFF"] } },
    include: {
      staffProfile: {
        include: {
          documents: {
            where: { deletedAt: null },
            orderBy: { expiresAt: "asc" },
          },
        },
      },
    },
    orderBy: { name: "asc" },
  });

  const safeStaff = staff.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    role: u.role,
    isActive: u.isActive,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
    staffProfile: u.staffProfile,
  }));

  return NextResponse.json({ items: safeStaff });
}

export async function POST(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json();
  const parsed = createStaffSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const email = normalizeEmail(parsed.data.email);
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return NextResponse.json(
      { error: "A user with that email already exists." },
      { status: 409 }
    );
  }

  const rawInviteToken = generateRandomToken(32);
  const tokenHash = sha256(rawInviteToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email,
        name: parsed.data.name.trim(),
        phone: parsed.data.phone?.trim() || null,
        role: parsed.data.role,
        isActive: true,
        staffProfile: {
          create: {
            staffType: parsed.data.staffType,
            roleTitle: parsed.data.roleTitle,
            payBasis: parsed.data.payBasis,
            rateCents: parsed.data.rateCents,
            startDate: parsed.data.startDate ? new Date(parsed.data.startDate) : new Date(),
            abnOrTaxId: parsed.data.abnOrTaxId || null,
          },
        },
      },
      include: { staffProfile: true },
    });

    await tx.verificationToken.create({
      data: {
        tokenHash,
        userId: user.id,
        email,
        type: "STAFF_INVITE",
        expiresAt,
      },
    });

    await recordAuditLog(
      {
        actorUserId: auth.user.id,
        actorEmail: auth.user.email,
        action: "STAFF_INVITED",
        entityType: "User",
        entityId: user.id,
        afterData: { email, role: user.role },
      },
      tx
    );

    return user;
  });

  const appUrl = process.env.APP_URL || "http://localhost:3000";
  const inviteUrl = `${appUrl}/set-password?token=${rawInviteToken}`;

  const emailRes = await sendTransactionalEmail({
    to: email,
    subject: "Welcome to TradiePro — Set your password",
    html: `<p>Hi ${created.name},</p><p>You have been invited to TradiePro. Click below to set your password and sign in:</p><p><a href="${inviteUrl}">${inviteUrl}</a></p>`,
  }).catch(() => ({ sent: false }));

  return NextResponse.json(
    {
      item: {
        id: created.id,
        name: created.name,
        email: created.email,
        role: created.role,
        staffProfile: created.staffProfile,
      },
      inviteUrl,
      emailSent: emailRes.sent,
    },
    { status: 201 }
  );
}
