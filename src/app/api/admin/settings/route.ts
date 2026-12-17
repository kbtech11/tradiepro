import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireStaffOrAdmin, verifyCsrfRequest } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";
import { formatZodError } from "@/lib/utils";
import type { Prisma } from "@prisma/client";

const updateSettingsSchema = z.object({
  company_profile: z
    .object({
      companyName: z.string().min(1),
      tradingName: z.string().optional(),
      registrationNumber: z.string().optional(),
      phone: z.string().optional(),
      email: z.string().email().or(z.literal("")).optional(),
      website: z.string().optional(),
      address: z.string().optional(),
      physicalAddressFooter: z.string().optional(),
    })
    .optional(),
  localization: z
    .object({
      currency: z.string().min(3).max(3),
      currencySymbol: z.string().min(1).max(4),
      taxName: z.string().min(1).max(20),
      taxRatePercent: z.number().min(0).max(100),
      timezone: z.string().min(1),
      dateFormat: z.enum(["DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"]),
    })
    .optional(),
  mileage_settings: z
    .object({
      rateCentsPerKm: z.number().int().min(0).max(10000),
    })
    .optional(),
  notification_settings: z
    .object({
      notifyOnNewLead: z.boolean(),
      notifyOnAssignment: z.boolean(),
      notifyOnReschedule: z.boolean(),
      notifyOnCancel: z.boolean(),
      notifyOnQuoteAccepted: z.boolean(),
      notifyOnPaymentReceived: z.boolean(),
      notifyOnDocumentExpiryDays: z.number().int().min(1).max(365),
      notifyOnFollowUpDue: z.boolean(),
    })
    .optional(),
});

export async function GET() {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const [settingsRows, serviceTypes, counters] = await Promise.all([
    prisma.setting.findMany(),
    prisma.serviceType.findMany({ orderBy: { sortOrder: "asc" } }),
    auth.user.role === "ADMIN"
      ? prisma.sequenceCounter.findMany({ orderBy: { key: "asc" } })
      : Promise.resolve([]),
  ]);

  const settings: Record<string, unknown> = {};
  for (const row of settingsRows) {
    settings[row.key] = row.value;
  }

  return NextResponse.json({
    settings,
    serviceTypes,
    counters,
  });
}

export async function PUT(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await req.json();
    const parsed = updateSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(formatZodError(parsed.error), { status: 400 });
    }

    const entries = Object.entries(parsed.data).filter(
      ([, v]) => v !== undefined
    );

    for (const [key, value] of entries) {
      await prisma.setting.upsert({
        where: { key },
        update: { value: value as Prisma.InputJsonValue },
        create: { key, value: value as Prisma.InputJsonValue },
      });
    }

    await recordAuditLog({
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
      action: "SETTINGS_UPDATED",
      entityType: "Setting",
      entityId: entries.map(([k]) => k).join(","),
      afterData: parsed.data,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Settings update error:", err);
    return NextResponse.json(
      { error: "Failed to save settings" },
      { status: 500 }
    );
  }
}
