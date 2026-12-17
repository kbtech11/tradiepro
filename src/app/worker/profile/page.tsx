import { ProtectedShell } from "@/components/layout/protected-shell";
import { WorkerProfileClient } from "@/components/worker/worker-profile-client";

export default function WorkerProfilePage() {
  return (
    <ProtectedShell allowedRoles={["STAFF", "ADMIN"]}>
      <WorkerProfileClient />
    </ProtectedShell>
  );
}
