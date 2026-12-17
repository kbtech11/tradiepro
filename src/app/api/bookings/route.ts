import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  buildBookingScopeWhere,
  canUserAccessLead,
  requireStaffOrAdmin,
  verifyCsrfRequest,
} from "@/lib/auth";
import {
  BookingConflictError,
  createBookingWithJob,
} from "@/lib/booking-service";
import { dispatchConversionEvent } from "@/lib/conversion-events";
import { formatZodError } from "@/lib/utils";
import { BookingStatus } from "@prisma/client";

const createBookingSchema = z.object({
  leadId: z.string().optional().nullable(),
  clientId: z.string().optional().nullable(),
  name: z.string().min(1, "Client name is required"),
  phone: z.string().optional().nullable(),
  email: z.string().email("Invalid email").or(z.literal("")).optional().nullable(),
  address: z.string().min(1, "Site address is required"),
  serviceTypeId: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  startTime: z.string().datetime({ message: "Valid ISO start time is required" }),
  durationMinutes: z.number().int().min(15).max(720).default(60),
  assignedStaffId: z.string().min(1, "Assigned staff member is required"),
});

export async function GET(req: Request) {
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const url = new URL(req.url);
  const start = url.searchParams.get("start");
  const end = url.searchParams.get("end");
  const staffId = url.searchParams.get("staffId");
  const status = url.searchParams.get("status");

  const where = {
    ...buildBookingScopeWhere(auth.user),
    ...(auth.user.role === "ADMIN" && staffId ? { assignedStaffId: staffId } : {}),
    ...(status ? { status: status as BookingStatus } : {}),
    ...(start && end
      ? {
          startTime: { gte: new Date(start) },
          endTime: { lte: new Date(end) },
        }
      : {}),
  };

  const items = await prisma.booking.findMany({
    where,
    include: {
      assignedStaff: { select: { id: true, name: true } },
      serviceType: { select: { id: true, name: true } },
      job: { select: { id: true, jobNumber: true, status: true } },
      history: {
        orderBy: { createdAt: "desc" },
        include: { changedBy: { select: { name: true } } },
      },
    },
    orderBy: { startTime: "asc" },
  });

  return NextResponse.json({ items });
}

export async function POST(req: Request) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json();
  const parsed = createBookingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  // Staff can only book for themselves and for leads they own
  const assignedStaffId =
    auth.user.role === "ADMIN" ? parsed.data.assignedStaffId : auth.user.id;

  if (parsed.data.leadId) {
    const canAccess = await canUserAccessLead(auth.user, parsed.data.leadId);
    if (!canAccess) {
      return NextResponse.json({ error: "Lead not found" }, { status: 404 });
    }
  }

  try {
    const result = await createBookingWithJob({
      leadId: parsed.data.leadId,
      clientId: parsed.data.clientId,
      name: parsed.data.name,
      phone: parsed.data.phone,
      email: parsed.data.email || null,
      address: parsed.data.address,
      serviceTypeId: parsed.data.serviceTypeId,
      description: parsed.data.description,
      startTime: new Date(parsed.data.startTime),
      durationMinutes: parsed.data.durationMinutes,
      assignedStaffId,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
    });

    await dispatchConversionEvent({
      eventName: "Schedule",
      leadId: parsed.data.leadId,
      bookingId: result.booking.id,
      jobId: result.job.id,
      email: result.booking.email,
      phone: result.booking.phone,
    }).catch(() => undefined);

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof BookingConflictError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    console.error("Booking create error:", err);
    return NextResponse.json(
      { error: "Unable to create booking" },
      { status: 500 }
    );
  }
}
