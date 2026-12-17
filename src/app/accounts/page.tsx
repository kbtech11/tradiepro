import { ProtectedShell } from "@/components/layout/protected-shell";
import { AccountsClient } from "@/components/accounts/accounts-client";

export default function AccountsPage() {
  return (
    <ProtectedShell allowedRoles={["ADMIN"]}>
      <AccountsClient />
    </ProtectedShell>
  );
}
