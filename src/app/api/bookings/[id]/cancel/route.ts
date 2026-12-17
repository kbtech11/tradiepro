import { NextResponse } from "next/server";
import { z } from "zod";
import {
  canUserAccessBooking,
  requireStaffOrAdmin,
  verifyCsrfRequest,
} from "@/lib/auth";
import { cancelBookingWithJob } from "@/lib/booking-service";
import { formatZodError } from "@/lib/utils";

const schema = z.object({
  reason: z.string().min(2, "Cancellation reason is required"),
  leadReturnStatus: z.enum(["FOLLOW_UP", "LOST"]).default("FOLLOW_UP"),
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
    const cancelled = await cancelBookingWithJob({
      bookingId: id,
      reason: parsed.data.reason,
      leadReturnStatus: parsed.data.leadReturnStatus,
      actorUserId: auth.user.id,
      actorEmail: auth.user.email,
    });
    return NextResponse.json({ item: cancelled });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unable to cancel booking";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
