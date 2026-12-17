import { ProtectedShell } from "@/components/layout/protected-shell";
import { HrAdminClient } from "@/components/hr/hr-admin-client";

export default function HrPage() {
  return (
    <ProtectedShell allowedRoles={["ADMIN"]}>
      <HrAdminClient />
    </ProtectedShell>
  );
}
