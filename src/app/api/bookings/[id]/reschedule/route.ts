import { NextResponse } from "next/server";
import { z } from "zod";
import {
  canUserAccessBooking,
  requireStaffOrAdmin,
  verifyCsrfRequest,
} from "@/lib/auth";
import {
  BookingConflictError,
  rescheduleBookingWithJob,
} from "@/lib/booking-service";
import { formatZodError } from "@/lib/utils";

const schema = z.object({
  newStartTime: z.string().datetime({ message: "Valid ISO date/time required" }),
  durationMinutes: z.number().int().min(15).max(720).optional(),
  reason: z.string().min(2, "Reason for rescheduling is required"),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await verifyCsrfRequest(req))) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
  }
  const auth = await requireStaffOrAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  if (!(await canUserAccessBooking(auth.user, id))) {
    return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  }

  const body = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(formatZodError(parsed.error), { status: 400 });
  }

  try {
    const updated = await rescheduleBookingWithJob({
      bookingId: id,
      newStartTime: new Date(parsed.data.newStartTime),
      durationMinutes: parsed.data.durationMinutes,
      reason: parsed.data.reason,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
    });
    return NextResponse.json({ item: updated });
  } catch (err) {
    if (err instanceof BookingConflictError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    const msg = err instanceof Error ? err.message : "Unable to reschedule booking";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
