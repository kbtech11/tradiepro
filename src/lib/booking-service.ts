import { prisma } from "./prisma";
import { nextSequenceNumber } from "./sequences";
import { recordAuditLog } from "./audit";
import { syncFollowUpForLeadStatus } from "./follow-up-triggers";
import { sendTransactionalEmail, sendSmsMessage } from "./integrations";
import { dispatchConversionEvent } from "./conversion-events";
import { notifyUser } from "./notifications";
import { getLocalizationSettings, getCompanyProfileSetting } from "./settings";
import { formatDateTimeInTz } from "./timezone";
import type { Prisma } from "@prisma/client";

export class BookingConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BookingConflictError";
  }
}

export async function checkStaffAvailability(
  params: {
    staffId: string;
    startTime: Date;
    endTime: Date;
    excludeBookingId?: string;
  },
  tx?: Prisma.TransactionClient
): Promise<{ available: boolean; reason?: string }> {
  const db = tx ?? prisma;

  // 1. Check overlapping active bookings (CANCELLED bookings do NOT block slots)
  const overlappingBooking = await db.booking.findFirst({
    where: {
      assignedStaffId: params.staffId,
      deletedAt: null,
      status: { in: ["CONFIRMED", "RESCHEDULED"] },
      ...(params.excludeBookingId ? { id: { not: params.excludeBookingId } } : {}),
      startTime: { lt: params.endTime },
      endTime: { gt: params.startTime },
    },
    select: { id: true, bookingNumber: true, startTime: true, endTime: true },
  });

  if (overlappingBooking) {
    return {
      available: false,
      reason: `Staff member already has booking ${overlappingBooking.bookingNumber} during this time slot.`,
    };
  }

  // 2. Check approved leave requests blocking this slot
  const overlappingLeave = await db.leaveRequest.findFirst({
    where: {
      staffId: params.staffId,
      status: "APPROVED",
      startDate: { lte: params.endTime },
      endDate: { gte: params.startTime },
    },
    select: { id: true, leaveType: true },
  });

  if (overlappingLeave) {
    return {
      available: false,
      reason: `Staff member is on approved ${overlappingLeave.leaveType} leave during this period.`,
    };
  }

  return { available: true };
}

export async function createBookingWithJob(params: {
  leadId?: string | null;
  clientId?: string | null;
  name: string;
  phone?: string | null;
  email?: string | null;
  address: string;
  serviceTypeId?: string | null;
  description?: string | null;
  startTime: Date;
  durationMinutes: number;
  assignedStaffId: string;
  actorUserId: string;
  actorEmail?: string | null;
}) {
  const endTime = new Date(
    params.startTime.getTime() + params.durationMinutes * 60 * 1000
  );

  const result = await prisma.$transaction(async (tx) => {
    const avail = await checkStaffAvailability(
      {
        staffId: params.assignedStaffId,
        startTime: params.startTime,
        endTime,
      },
      tx
    );

    if (!avail.available) {
      throw new BookingConflictError(
        avail.reason || "Selected time slot is not available."
      );
    }

    // Resolve or create Client
    let resolvedClientId = params.clientId ?? null;
    let leadRecord = null;
    if (params.leadId) {
      leadRecord = await tx.lead.findUnique({
        where: { id: params.leadId },
      });
      if (leadRecord?.clientId) {
        resolvedClientId = leadRecord.clientId;
      }
    }

    if (!resolvedClientId && params.email) {
      const existingClient = await tx.client.findFirst({
        where: {
          email: params.email.toLowerCase().trim(),
          deletedAt: null,
        },
      });
      if (existingClient) {
        resolvedClientId = existingClient.id;
      }
    }

    if (!resolvedClientId) {
      const createdClient = await tx.client.create({
        data: {
          name: params.name,
          email: params.email?.toLowerCase().trim() || null,
          phone: params.phone || null,
          address: params.address,
          source: leadRecord?.source ?? "OTHER",
          utmSource: leadRecord?.utmSource ?? null,
          utmMedium: leadRecord?.utmMedium ?? null,
          utmCampaign: leadRecord?.utmCampaign ?? null,
          utmContent: leadRecord?.utmContent ?? null,
          utmTerm: leadRecord?.utmTerm ?? null,
          gclid: leadRecord?.gclid ?? null,
          fbclid: leadRecord?.fbclid ?? null,
          assignedStaffId: params.assignedStaffId,
          createdById: params.actorUserId,
        },
      });
      resolvedClientId = createdClient.id;
    }

    const [bookingNumber, jobNumber] = await Promise.all([
      nextSequenceNumber("BOOKING", tx),
      nextSequenceNumber("JOB", tx),
    ]);

    const booking = await tx.booking.create({
      data: {
        bookingNumber,
        leadId: params.leadId ?? null,
        clientId: resolvedClientId,
        name: params.name,
        phone: params.phone ?? null,
        email: params.email?.toLowerCase().trim() ?? null,
        address: params.address,
        serviceTypeId: params.serviceTypeId ?? null,
        description: params.description ?? null,
        startTime: params.startTime,
        endTime,
        durationMinutes: params.durationMinutes,
        assignedStaffId: params.assignedStaffId,
        status: "CONFIRMED",
        createdById: params.actorUserId,
      },
    });

    await tx.bookingHistory.create({
      data: {
        bookingId: booking.id,
        action: "CREATED",
        newStartTime: params.startTime,
        newEndTime: endTime,
        reason: "Booking created",
        changedById: params.actorUserId,
      },
    });

    // Update lead to BOOKED & stop follow-ups
    if (params.leadId) {
      await tx.lead.update({
        where: { id: params.leadId },
        data: {
          status: "BOOKED",
          clientId: resolvedClientId,
          convertedAt: new Date(),
        },
      });
      await tx.leadActivity.create({
        data: {
          leadId: params.leadId,
          userId: params.actorUserId,
          type: "BOOKING_CREATED",
          title: `Booking ${bookingNumber} confirmed`,
          details: `Scheduled for ${params.startTime.toISOString()} (${params.durationMinutes} mins)`,
        },
      });
      await syncFollowUpForLeadStatus(params.leadId, "BOOKED", tx);
    }

    // Create linked Job (SCHEDULED)
    const serviceType = params.serviceTypeId
      ? await tx.serviceType.findUnique({ where: { id: params.serviceTypeId } })
      : null;

    const jobTitle = serviceType
      ? `${serviceType.name} — ${params.name}`
      : `Service Job — ${params.name}`;

    const job = await tx.job.create({
      data: {
        jobNumber,
        clientId: resolvedClientId,
        bookingId: booking.id,
        leadId: params.leadId ?? null,
        serviceTypeId: params.serviceTypeId ?? null,
        title: jobTitle,
        description: params.description ?? null,
        siteAddress: params.address,
        scheduledStart: params.startTime,
        scheduledEnd: endTime,
        estimatedDurationMinutes: params.durationMinutes,
        status: "SCHEDULED",
        priority: "MEDIUM",
        createdById: params.actorUserId,
        assignments: {
          create: {
            staffId: params.assignedStaffId,
            assignedById: params.actorUserId,
          },
        },
        statusHistory: {
          create: {
            fromStatus: null,
            toStatus: "SCHEDULED",
            changedById: params.actorUserId,
            note: `Auto-created from booking ${bookingNumber}`,
          },
        },
      },
    });

    await recordAuditLog(
      {
        actorUserId: params.actorUserId,
        actorEmail: params.actorEmail,
        action: "BOOKING_CREATED",
        entityType: "Booking",
        entityId: booking.id,
        afterData: { bookingNumber, jobId: job.id, startTime: params.startTime },
      },
      tx
    );

    return { booking, job };
  });

  // Best-effort notifications (non-blocking if email/SMS not configured)
  const [loc, company] = await Promise.all([
    getLocalizationSettings(),
    getCompanyProfileSetting(),
  ]);
  const formattedStart = formatDateTimeInTz(result.booking.startTime, loc.timezone);

  if (result.booking.email) {
    await sendTransactionalEmail({
      to: result.booking.email,
      subject: `Booking Confirmed (${result.booking.bookingNumber}) — ${company.companyName}`,
      html: `<p>Hi ${result.booking.name},</p><p>Your booking <strong>${result.booking.bookingNumber}</strong> is confirmed for <strong>${formattedStart}</strong> at ${result.booking.address}.</p><p>Thank you,<br/>${company.companyName}</p>`,
    }).catch(() => undefined);
  }
  if (result.booking.phone) {
    await sendSmsMessage({
      to: result.booking.phone,
      body: `${company.companyName}: Booking ${result.booking.bookingNumber} confirmed for ${formattedStart} at ${result.booking.address}.`,
    }).catch(() => undefined);
  }
  await notifyUser({
    userId: params.assignedStaffId,
    type: "BOOKING_ASSIGNED",
    title: `New Booking ${result.booking.bookingNumber}`,
    message: `${result.booking.name} scheduled for ${formattedStart} at ${result.booking.address}`,
    linkUrl: `/jobs/${result.job.id}`,
    sendEmail: false,
  }).catch(() => undefined);

  await dispatchConversionEvent({
    eventName: "Schedule",
    leadId: result.booking.leadId,
    bookingId: result.booking.id,
    jobId: result.job.id,
    email: result.booking.email,
    phone: result.booking.phone,
  }).catch(() => undefined);

  return result;
}

export async function rescheduleBookingWithJob(params: {
  bookingId: string;
  newStartTime: Date;
  durationMinutes?: number;
  reason: string;
  actorUserId: string;
  actorEmail?: string | null;
}) {
  const existing = await prisma.booking.findUnique({
    where: { id: params.bookingId },
    include: { job: true },
  });
  if (!existing || existing.deletedAt) {
    throw new Error("Booking not found.");
  }
  if (existing.status === "CANCELLED") {
    throw new Error("Cannot reschedule a cancelled booking.");
  }

  const duration = params.durationMinutes ?? existing.durationMinutes;
  const newEndTime = new Date(
    params.newStartTime.getTime() + duration * 60 * 1000
  );

  const updated = await prisma.$transaction(async (tx) => {
    const avail = await checkStaffAvailability(
      {
        staffId: existing.assignedStaffId,
        startTime: params.newStartTime,
        endTime: newEndTime,
        excludeBookingId: existing.id,
      },
      tx
    );

    if (!avail.available) {
      throw new BookingConflictError(
        avail.reason || "Requested reschedule slot is not available."
      );
    }

    const booking = await tx.booking.update({
      where: { id: existing.id },
      data: {
        startTime: params.newStartTime,
        endTime: newEndTime,
        durationMinutes: duration,
        status: "RESCHEDULED",
      },
    });

    await tx.bookingHistory.create({
      data: {
        bookingId: existing.id,
        action: "RESCHEDULED",
        previousStartTime: existing.startTime,
        previousEndTime: existing.endTime,
        newStartTime: params.newStartTime,
        newEndTime,
        reason: params.reason,
        changedById: params.actorUserId,
      },
    });

    if (existing.job) {
      await tx.job.update({
        where: { id: existing.job.id },
        data: {
          scheduledStart: params.newStartTime,
          scheduledEnd: newEndTime,
          estimatedDurationMinutes: duration,
        },
      });
      await tx.jobStatusHistory.create({
        data: {
          jobId: existing.job.id,
          fromStatus: existing.job.status,
          toStatus: existing.job.status,
          changedById: params.actorUserId,
          note: `Rescheduled: ${params.reason}`,
        },
      });
    }

    if (existing.leadId) {
      await tx.leadActivity.create({
        data: {
          leadId: existing.leadId,
          userId: params.actorUserId,
          type: "BOOKING_RESCHEDULED",
          title: `Booking ${existing.bookingNumber} rescheduled`,
          details: `Reason: ${params.reason}`,
        },
      });
    }

    await recordAuditLog(
      {
        actorUserId: params.actorUserId,
        actorEmail: params.actorEmail,
        action: "BOOKING_RESCHEDULED",
        entityType: "Booking",
        entityId: existing.id,
        beforeData: { startTime: existing.startTime, endTime: existing.endTime },
        afterData: { startTime: params.newStartTime, endTime: newEndTime, reason: params.reason },
      },
      tx
    );

    return booking;
  });

  const [loc, company] = await Promise.all([
    getLocalizationSettings(),
    getCompanyProfileSetting(),
  ]);
  const formattedStart = formatDateTimeInTz(updated.startTime, loc.timezone);

  if (updated.email) {
    await sendTransactionalEmail({
      to: updated.email,
      subject: `Booking Rescheduled (${updated.bookingNumber}) — ${company.companyName}`,
      html: `<p>Hi ${updated.name},</p><p>Your booking <strong>${updated.bookingNumber}</strong> has been rescheduled to <strong>${formattedStart}</strong>.</p><p>Reason: ${params.reason}</p>`,
    }).catch(() => undefined);
  }
  if (updated.phone) {
    await sendSmsMessage({
      to: updated.phone,
      body: `${company.companyName}: Booking ${updated.bookingNumber} rescheduled to ${formattedStart}.`,
    }).catch(() => undefined);
  }
  await notifyUser({
    userId: existing.assignedStaffId,
    type: "BOOKING_RESCHEDULED",
    title: `Booking ${updated.bookingNumber} Rescheduled`,
    message: `Moved to ${formattedStart}. Reason: ${params.reason}`,
    linkUrl: existing.job ? `/jobs/${existing.job.id}` : "/calendar",
  }).catch(() => undefined);

  return updated;
}

export async function cancelBookingWithJob(params: {
  bookingId: string;
  reason: string;
  leadReturnStatus?: "FOLLOW_UP" | "LOST";
  actorUserId: string;
  actorEmail?: string | null;
}) {
  const existing = await prisma.booking.findUnique({
    where: { id: params.bookingId },
    include: { job: true },
  });
  if (!existing || existing.deletedAt) {
    throw new Error("Booking not found.");
  }
  if (existing.status === "CANCELLED") {
    return existing;
  }

  const leadReturn = params.leadReturnStatus ?? "FOLLOW_UP";

  const cancelled = await prisma.$transaction(async (tx) => {
    const booking = await tx.booking.update({
      where: { id: existing.id },
      data: {
        status: "CANCELLED",
        cancelReason: params.reason,
      },
    });

    await tx.bookingHistory.create({
      data: {
        bookingId: existing.id,
        action: "CANCELLED",
        previousStartTime: existing.startTime,
        previousEndTime: existing.endTime,
        reason: params.reason,
        changedById: params.actorUserId,
      },
    });

    if (existing.job) {
      await tx.job.update({
        where: { id: existing.job.id },
        data: { status: "CANCELLED" },
      });
      await tx.jobStatusHistory.create({
        data: {
          jobId: existing.job.id,
          fromStatus: existing.job.status,
          toStatus: "CANCELLED",
          changedById: params.actorUserId,
          note: `Booking cancelled: ${params.reason}`,
        },
      });
    }

    if (existing.leadId) {
      await tx.lead.update({
        where: { id: existing.leadId },
        data: { status: leadReturn },
      });
      await tx.leadActivity.create({
        data: {
          leadId: existing.leadId,
          userId: params.actorUserId,
          type: "BOOKING_CANCELLED",
          title: `Booking ${existing.bookingNumber} cancelled`,
          details: `Reason: ${params.reason}. Lead returned to ${leadReturn}.`,
        },
      });
      await syncFollowUpForLeadStatus(existing.leadId, leadReturn, tx);
    }

    await recordAuditLog(
      {
        actorUserId: params.actorUserId,
        actorEmail: params.actorEmail,
        action: "BOOKING_CANCELLED",
        entityType: "Booking",
        entityId: existing.id,
        afterData: { reason: params.reason, leadReturn },
      },
      tx
    );

    return booking;
  });

  const company = await getCompanyProfileSetting();
  if (cancelled.email) {
    await sendTransactionalEmail({
      to: cancelled.email,
      subject: `Booking Cancelled (${cancelled.bookingNumber}) — ${company.companyName}`,
      html: `<p>Hi ${cancelled.name},</p><p>Your booking <strong>${cancelled.bookingNumber}</strong> has been cancelled.</p><p>Reason: ${params.reason}</p>`,
    }).catch(() => undefined);
  }
  if (cancelled.phone) {
    await sendSmsMessage({
      to: cancelled.phone,
      body: `${company.companyName}: Booking ${cancelled.bookingNumber} has been cancelled.`,
    }).catch(() => undefined);
  }
  await notifyUser({
    userId: existing.assignedStaffId,
    type: "BOOKING_CANCELLED",
    title: `Booking ${cancelled.bookingNumber} Cancelled`,
    message: `Slot freed. Reason: ${params.reason}`,
    linkUrl: "/calendar",
  }).catch(() => undefined);

  return cancelled;
}
