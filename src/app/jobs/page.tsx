import { ProtectedShell } from "@/components/layout/protected-shell";
import { JobsClient } from "@/components/jobs/jobs-client";

export default function JobsPage() {
  return (
    <ProtectedShell allowedRoles={["ADMIN", "STAFF"]}>
      {(user) => <JobsClient userRole={user.role} currentUserId={user.id} />}
    </ProtectedShell>
  );
}
