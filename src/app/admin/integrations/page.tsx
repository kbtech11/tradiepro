import { ProtectedShell } from "@/components/layout/protected-shell";
import { AdminIntegrationsClient } from "@/components/admin/admin-integrations-client";

export default function AdminIntegrationsPage() {
  return (
    <ProtectedShell allowedRoles={["ADMIN"]}>
      <AdminIntegrationsClient />
    </ProtectedShell>
  );
}
