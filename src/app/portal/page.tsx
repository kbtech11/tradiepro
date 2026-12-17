import { Suspense } from "react";
import { ProtectedShell } from "@/components/layout/protected-shell";
import { ClientPortalClient } from "@/components/portal/client-portal-client";

export default function ClientPortalPage() {
  return (
    <ProtectedShell allowedRoles={["CLIENT"]}>
      <Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading Client Portal...</div>}>
        <ClientPortalClient />
      </Suspense>
    </ProtectedShell>
  );
}
