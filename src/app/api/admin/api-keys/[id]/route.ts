import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, verifyCsrfRequest } from "@/lib/auth";
import { recordAuditLog } from "@/lib/audit";

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const updated = await prisma.apiKey.update({
    where: { id },
    data: { isActive: false, revokedAt: new Date() },
  });

  await recordAuditLog({
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    action: "API_KEY_REVOKED",
    entityType: "ApiKey",
    entityId: id,
  });

  return NextResponse.json({ item: { id: updated.id, isActive: updated.isActive } });
}
