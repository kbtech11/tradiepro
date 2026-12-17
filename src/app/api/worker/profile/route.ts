import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  hashPassword,
  requireStaffOrAdmin,
  verifyCsrfRequest,
  verifyPassword,
} from "@/lib/auth";
import { getSignedFileUrl } from "@/lib/storage";
import { formatZodError } from "@/lib/utils";

export async function GET() {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const user = await prisma.user.findUnique({
    where: { id: auth.user.id },
    include: { staffProfile: true },
  });
  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const avatarUrl = user.avatarKey
    ? await getSignedFileUrl(user.avatarKey, 1800)
    : null;

  return NextResponse.json({
    profile: {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      avatarUrl,
      role: user.role,
      staffProfile: user.staffProfile,
    },
  });
}

const patchSchema = z.object({
  name: z.string().min(1).optional(),
  phone: z.string().optional().nullable(),
  avatarKey: z.string().optional().nullable(),
  emergencyContactName: z.string().optional().nullable(),
  emergencyContactPhone: z.string().optional().nullable(),
  emergencyContactRelation: z.string().optional().nullable(),
  bankAccountName: z.string().optional().nullable(),
  bankBsb: z.string().optional().nullable(),
  bankAccountNumber: z.string().optional().nullable(),
  currentPassword: z.string().optional(),
  newPassword: z.string().min(8).optional(),
});

export async function PATCH(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json();
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const user = await prisma.user.findUnique({ where: { id: auth.user.id } });
  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  let nextPasswordHash: string | undefined;
  if (parsed.data.newPassword) {
    if (!parsed.data.currentPassword || !user.passwordHash) {
      return NextResponse.json(
        { error: "Current password is required to change password" },
        { status: 400 }
      );
    }
    const ok = await verifyPassword(parsed.data.currentPassword, user.passwordHash);
    if (!ok) {
      return NextResponse.json(
        { error: "Current password is incorrect" },
        { status: 400 }
      );
    }
    nextPasswordHash = await hashPassword(parsed.data.newPassword);
  }

  await prisma.user.update({
    where: { id: auth.user.id },
    data: {
      ...(parsed.data.name ? { name: parsed.data.name } : {}),
      ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone } : {}),
      ...(parsed.data.avatarKey !== undefined ? { avatarKey: parsed.data.avatarKey } : {}),
      ...(nextPasswordHash ? { passwordHash: nextPasswordHash } : {}),
      staffProfile: {
        upsert: {
          create: {
            emergencyContactName: parsed.data.emergencyContactName || null,
            emergencyContactPhone: parsed.data.emergencyContactPhone || null,
            emergencyContactRelation: parsed.data.emergencyContactRelation || null,
            bankAccountName: parsed.data.bankAccountName || null,
            bankBsb: parsed.data.bankBsb || null,
            bankAccountNumber: parsed.data.bankAccountNumber || null,
          },
          update: {
            ...(parsed.data.emergencyContactName !== undefined
              ? { emergencyContactName: parsed.data.emergencyContactName }
              : {}),
            ...(parsed.data.emergencyContactPhone !== undefined
              ? { emergencyContactPhone: parsed.data.emergencyContactPhone }
              : {}),
            ...(parsed.data.emergencyContactRelation !== undefined
              ? { emergencyContactRelation: parsed.data.emergencyContactRelation }
              : {}),
            ...(parsed.data.bankAccountName !== undefined
              ? { bankAccountName: parsed.data.bankAccountName }
              : {}),
            ...(parsed.data.bankBsb !== undefined
              ? { bankBsb: parsed.data.bankBsb }
              : {}),
            ...(parsed.data.bankAccountNumber !== undefined
              ? { bankAccountNumber: parsed.data.bankAccountNumber }
              : {}),
          },
        },
      },
    },
  });

  return NextResponse.json({ ok: true });
}
