import { ProtectedShell } from "@/components/layout/protected-shell";
import { CrmClient } from "@/components/crm/crm-client";

export default function CrmPage() {
  return (
    <ProtectedShell allowedRoles={["ADMIN", "STAFF"]}>
      {(user) => <CrmClient userRole={user.role} currentUserId={user.id} />}
    </ProtectedShell>
  );
}
