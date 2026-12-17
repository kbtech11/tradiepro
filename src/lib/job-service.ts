import { prisma } from "./prisma";
import { recordAuditLog } from "./audit";
import { dispatchConversionEvent } from "./conversion-events";
import type { JobStatus, Prisma } from "@prisma/client";

export class JobPhotoGateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JobPhotoGateError";
  }
}

export async function checkJobCompletionPhotoGate(
  jobId: string,
  tx?: Prisma.TransactionClient
): Promise<{ ok: boolean; beforeCount: number; afterCount: number }> {
  const db = tx ?? prisma;
  const [beforeCount, afterCount] = await Promise.all([
    db.jobPhoto.count({
      where: { jobId, photoType: "BEFORE", deletedAt: null },
    }),
    db.jobPhoto.count({
      where: { jobId, photoType: "AFTER", deletedAt: null },
    }),
  ]);
  return {
    ok: beforeCount >= 1 && afterCount >= 1,
    beforeCount,
    afterCount,
  };
}

export async function transitionJobStatus(params: {
  jobId: string;
  toStatus: JobStatus;
  actorUserId: string;
  actorEmail?: string | null;
  note?: string | null;
}) {
  const existing = await prisma.job.findUnique({
    where: { id: params.jobId },
    include: {
      client: true,
      lead: true,
      assignments: true,
    },
  });
  if (!existing || existing.deletedAt) {
    throw new Error("Job not found.");
  }

  // HARD SERVER-SIDE RULE: Job cannot be marked COMPLETED without at least 1 BEFORE and 1 AFTER photo
  if (params.toStatus === "COMPLETED") {
    const gate = await checkJobCompletionPhotoGate(existing.id);
    if (!gate.ok) {
      throw new JobPhotoGateError(
        `Cannot mark job Completed: at least one BEFORE photo (found ${gate.beforeCount}) and one AFTER photo (found ${gate.afterCount}) are required.`
      );
    }
  }

  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    const job = await tx.job.update({
      where: { id: existing.id },
      data: {
        status: params.toStatus,
        ...(params.toStatus === "IN_PROGRESS" && !existing.startedAt
          ? { startedAt: now }
          : {}),
        ...(params.toStatus === "COMPLETED" && !existing.completedAt
          ? { completedAt: now }
          : {}),
      },
    });

    await tx.jobStatusHistory.create({
      data: {
        jobId: existing.id,
        fromStatus: existing.status,
        toStatus: params.toStatus,
        changedById: params.actorUserId,
        note: params.note || null,
      },
    });

    if (params.toStatus === "COMPLETED" && existing.bookingId) {
      await tx.booking.update({
        where: { id: existing.bookingId },
        data: { status: "COMPLETED" },
      });
    }

    if (params.toStatus === "COMPLETED" && existing.leadId) {
      await tx.lead.update({
        where: { id: existing.leadId },
        data: { status: "WON" },
      });
    }

    await recordAuditLog(
      {
        actorUserId: params.actorUserId,
        actorEmail: params.actorEmail,
        action: "JOB_STATUS_CHANGED",
        entityType: "Job",
        entityId: existing.id,
        beforeData: { status: existing.status },
        afterData: { status: params.toStatus, note: params.note },
      },
      tx
    );

    return job;
  });

  if (params.toStatus === "COMPLETED" || params.toStatus === "PAID") {
    await dispatchConversionEvent({
      eventName: "Purchase",
      leadId: existing.leadId,
      bookingId: existing.bookingId,
      jobId: existing.id,
      email: existing.client.email,
      phone: existing.client.phone,
      valueCents: existing.lead?.estimatedValueCents ?? 0,
      fbclid: existing.lead?.fbclid ?? existing.client.fbclid,
      gclid: existing.lead?.gclid ?? existing.client.gclid,
    }).catch(() => undefined);
  }

  return updated;
}
