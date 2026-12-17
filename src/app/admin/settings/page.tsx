import { ProtectedShell } from "@/components/layout/protected-shell";
import { AdminSettingsClient } from "@/components/admin/admin-settings-client";

export default function AdminSettingsPage() {
  return (
    <ProtectedShell allowedRoles={["ADMIN"]}>
      <AdminSettingsClient />
    </ProtectedShell>
  );
}
