import { ProtectedShell } from "@/components/layout/protected-shell";
import { CalendarClient } from "@/components/calendar/calendar-client";

export default function CalendarPage() {
  return (
    <ProtectedShell allowedRoles={["ADMIN", "STAFF"]}>
      {(user) => <CalendarClient userRole={user.role} currentUserId={user.id} />}
    </ProtectedShell>
  );
}
