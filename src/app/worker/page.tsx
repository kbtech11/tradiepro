import { ProtectedShell } from "@/components/layout/protected-shell";
import { WorkerDayClient } from "@/components/worker/worker-day-client";

export default function WorkerDayPage() {
  return (
    <ProtectedShell allowedRoles={["STAFF", "ADMIN"]}>
      <WorkerDayClient />
    </ProtectedShell>
  );
}
