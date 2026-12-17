import { ProtectedShell } from "@/components/layout/protected-shell";
import { MarketingClient } from "@/components/marketing/marketing-client";

export default function MarketingPage() {
  return (
    <ProtectedShell allowedRoles={["ADMIN"]}>
      <MarketingClient />
    </ProtectedShell>
  );
}
