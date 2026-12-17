import { ProtectedShell } from "@/components/layout/protected-shell";
import { WorkerHrClient } from "@/components/worker/worker-hr-client";

export default function WorkerHrPage() {
  return (
    <ProtectedShell allowedRoles={["STAFF", "ADMIN"]}>
      <WorkerHrClient />
    </ProtectedShell>
  );
}
