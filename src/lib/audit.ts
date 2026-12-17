import { prisma } from "./prisma";
import type { Prisma } from "@prisma/client";

export interface AuditInput {
  actorUserId?: string | null;
  actorEmail?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  beforeData?: unknown;
  afterData?: unknown;
  ipAddress?: string | null;
}

export async function recordAuditLog(
  input: AuditInput,
  tx?: Prisma.TransactionClient
) {
  const client = tx ?? prisma;
  try {
    await client.auditLog.create({
      data: {
        actorUserId: input.actorUserId ?? null,
        actorEmail: input.actorEmail ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        beforeData: (input.beforeData as Prisma.InputJsonValue) ?? undefined,
        afterData: (input.afterData as Prisma.InputJsonValue) ?? undefined,
        ipAddress: input.ipAddress ?? null,
      },
    });
  } catch (err) {
    console.error("Failed to write audit log:", err);
  }
}
