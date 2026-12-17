import { ProtectedShell } from "@/components/layout/protected-shell";
import { AuditLogClient } from "@/components/admin/audit-log-client";

export default function AuditLogPage() {
  return (
    <ProtectedShell allowedRoles={["ADMIN"]}>
      <AuditLogClient />
    </ProtectedShell>
  );
}
