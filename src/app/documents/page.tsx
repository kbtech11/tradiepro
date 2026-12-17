import { ProtectedShell } from "@/components/layout/protected-shell";
import { DocumentsClient } from "@/components/documents/documents-client";

export default function DocumentsPage() {
  return (
    <ProtectedShell allowedRoles={["ADMIN", "STAFF"]}>
      {(user) => <DocumentsClient userRole={user.role} />}
    </ProtectedShell>
  );
}
