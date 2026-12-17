import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import {
  getIntegrationStatusList,
  saveIntegrationConfig,
} from "@/lib/integrations";
import { recordAuditLog } from "@/lib/audit";
import { formatZodError } from "@/lib/utils";
import { IntegrationProvider } from "@prisma/client";

const saveSchema = z.object({
  provider: z.nativeEnum(IntegrationProvider),
  isEnabled: z.boolean(),
  config: z.record(z.string()),
});

export async function GET() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const items = await getIntegrationStatusList();
  return NextResponse.json({ items });
}

export async function PUT(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json();
  const parsed = saveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  const result = await saveIntegrationConfig({
    provider: parsed.data.provider,
    isEnabled: parsed.data.isEnabled,
    config: parsed.data.config,
    actorUserId: auth.user.id,
  });

  await recordAuditLog({
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    action: "INTEGRATION_UPDATED",
    entityType: "Integration",
    entityId: parsed.data.provider,
    afterData: {
      isEnabled: parsed.data.isEnabled,
      maskedPreview: result.maskedPreview,
    },
  });

  return NextResponse.json({ item: result });
}
