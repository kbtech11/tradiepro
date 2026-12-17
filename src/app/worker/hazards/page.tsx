import { ProtectedShell } from "@/components/layout/protected-shell";
import { WorkerHazardsClient } from "@/components/worker/worker-hazards-client";

export default function WorkerHazardsPage() {
  return (
    <ProtectedShell allowedRoles={["STAFF", "ADMIN"]}>
      <WorkerHazardsClient />
    </ProtectedShell>
  );
}
