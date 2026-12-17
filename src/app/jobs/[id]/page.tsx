import { ProtectedShell } from "@/components/layout/protected-shell";
import { JobDetailClient } from "@/components/jobs/job-detail-client";

export default async function JobDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <ProtectedShell allowedRoles={["ADMIN", "STAFF"]}>
      {(user) => <JobDetailClient jobId={id} userRole={user.role} />}
    </ProtectedShell>
  );
}
